"""What every tool shares: its definition, the per-turn context, the result type and the error tools raise.

A tool is a JSON schema (sent to the model), a Pydantic model for its arguments (checked before it runs)
and an async handler. The company always comes from ToolContext, which the server builds; no tool takes a
company id from the model, so one company's tools can never read another's data."""
import json
import logging
import time
from collections import Counter
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel, ValidationError

log = logging.getLogger(__name__)

#: Most characters of one tool result sent back to the model.
RESULT_LIMIT = 6000


class ToolError(Exception):
    """A problem the model should hear about in one short sentence; the reply carries on."""


class NoArgs(BaseModel):
    """For tools that take no arguments. Extra keys the model sends are ignored."""


@dataclass
class Out:
    """A tool result: text for the model, and the grey line shown under the reply ("read: FSSAI licensing page")."""
    text: str
    label: str = ""


@dataclass
class Tool:
    name: str
    description: str
    args: type[BaseModel]
    handler: Callable[["ToolContext", Any], Awaitable[Out | str]]
    label: str = ""  # used when the handler gives none, e.g. "checked the company profile"
    per_turn: int | None = None  # at most this many calls in one reply (web_search 1, generate_image 3)

    def spec(self) -> dict[str, Any]:
        """The OpenAI-style function definition."""
        schema = self.args.model_json_schema()
        params = {"type": "object", "properties": schema.get("properties", {})}
        if schema.get("required"):
            params["required"] = schema["required"]
        for prop in params["properties"].values():
            prop.pop("title", None)
        return {"type": "function", "function": {"name": self.name, "description": self.description, "parameters": params}}


@dataclass
class Citable:
    """Something found by a tool that the answer may cite by id: W1 (web), O1 (official search), P1 (official page),
    D12 (a company document)."""
    id: str
    title: str
    url: str
    kind: str  # web, official, page, document
    date: str | None = None
    text: str = ""  # what the agent read (official pages), so the reply can be checked against it


@dataclass
class ToolContext:
    """Everything a tool may know about this turn. Built by the server; the model never sets any of it."""
    company_id: int
    agent: str
    question: str = ""
    message_id: int | None = None  # the founder's Boardroom message, when there is one
    ctx: Any = None  # CompanyContext, for profile and documents
    progress: Callable[[str], Awaitable[None]] | None = None  # shows "Legal is reading …" while a tool runs
    calls: int = 0
    counts: Counter = field(default_factory=Counter)
    citables: dict[str, Citable] = field(default_factory=dict)
    conversation: list[dict[str, Any]] | None = None  # the tool loop's messages, for one server correction
    model: str | None = None
    chunks: dict[str, Any] = field(default_factory=dict)  # chunk_id -> KnowledgeChunk seen this turn
    log: list[dict[str, Any]] = field(default_factory=list)
    searched_knowledge: bool = False
    filed: dict[str, Any] | None = None  # set when file_document_version filed a new version
    routed: str | None = None  # set when route_to_agent handed the question on
    max_rounds: int | None = None  # fewer model rounds than TOOL_MAX_ROUNDS (stage research keeps a stage under 12 calls)

    def cite(self, kind: str, title: str, url: str, date: str | None = None, text: str = "") -> str:
        """Registers a citable result and returns its id. The same URL keeps the same id within a turn."""
        for c in self.citables.values():
            if c.url == url and c.kind == kind:
                c.text = c.text or text
                return c.id
        prefix = {"web": "W", "official": "O", "page": "P", "document": "D"}[kind]
        n = sum(1 for c in self.citables.values() if c.kind == kind) + 1
        cid = f"{prefix}{n}"
        self.citables[cid] = Citable(cid, title[:200], url, kind, date, text)
        return cid


def parse_args(raw: str | dict | None) -> dict[str, Any]:
    """Tool arguments arrive as a JSON string; "" or "null" (a tool with no arguments) means {}."""
    if isinstance(raw, dict):
        return raw
    if not raw or raw.strip() in ("", "null"):
        return {}
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise ValueError("arguments must be a JSON object")
    return value


def summarise_args(args: dict[str, Any]) -> str:
    text = ", ".join(f"{k}={str(v)[:80]}" for k, v in args.items())
    return text[:300]


async def execute(tc: ToolContext, name: str, raw_args: str | dict | None, max_calls: int) -> str:
    """Runs one tool call for the model: checks the name, the agent's allowlist, the arguments and the limits,
    runs the handler and logs it. Always returns text; a failure becomes a short error the model can read."""
    from .permissions import allowed
    from .registry import REGISTRY

    started = time.monotonic()
    tool = REGISTRY.get(name)
    args: dict[str, Any] = {}
    label, ok, error = name, False, None
    try:
        if tool is None:
            raise ToolError(f"There is no tool called {name}.")
        if name not in allowed(tc.agent):
            raise ToolError(f"The {tc.agent} agent may not use {name}.")
        if tc.calls >= max_calls:
            raise ToolError("Tool call limit reached for this reply. Answer with what you have.")
        if tool.per_turn is not None and tc.counts[name] >= tool.per_turn:
            raise ToolError(f"{name} may be used at most {tool.per_turn} time(s) per reply.")
        try:
            args = parse_args(raw_args)
            parsed = tool.args.model_validate(args)
        except (ValueError, ValidationError) as exc:
            raise ToolError(f"Invalid arguments for {name}: {str(exc).splitlines()[0][:200]}") from exc
        tc.calls += 1
        tc.counts[name] += 1
        if tc.progress:
            await tc.progress(name)
        result = await tool.handler(tc, parsed)
        out = result if isinstance(result, Out) else Out(str(result))
        label, ok, text = out.label or tool.label or name, True, out.text
    except ToolError as exc:
        error = str(exc)
        text = f"Error: {error}"
        label = f"{tool.label or name} (stopped: {error[:90]})" if tool else name
    except Exception as exc:  # noqa: BLE001  a tool bug must never break the reply
        log.exception("Tool %s failed", name)
        error = f"{type(exc).__name__}"
        text = "Error: the tool failed. Answer without it."
        label = f"{tool.label if tool else name} (failed)"
    ms = int((time.monotonic() - started) * 1000)
    entry = {"tool": name, "label": label, "ok": ok, "ms": ms}
    tc.log.append(entry)
    await _save_log(tc, name, args, entry, error)
    log.info("tool agent=%s tool=%s args=%s ms=%d ok=%s", tc.agent, name, summarise_args(args), ms, ok)
    return text[:RESULT_LIMIT]


async def _save_log(tc: ToolContext, name: str, args: dict[str, Any], entry: dict[str, Any], error: str | None) -> None:
    from ..db import Session
    from ..models import ToolCall
    try:
        async with Session() as s:
            s.add(ToolCall(company_id=tc.company_id, message_id=tc.message_id, agent=tc.agent, tool=name,
                           args_summary=summarise_args(args), label=entry["label"][:200], ok=entry["ok"],
                           error=(error or "")[:300] or None, duration_ms=entry["ms"]))
            await s.commit()
    except Exception:  # noqa: BLE001  logging must not break the reply
        log.exception("Could not save the tool log")
