"""BaseAgent: one department. It builds a prompt, calls the LLM through nim_client, and checks the JSON.
run_tools() is the tool loop: model -> tool calls -> checked and run -> results back -> final JSON answer."""
import json
import logging
from typing import Any, TypeVar

from pydantic import BaseModel, ValidationError

from ..config import settings
from ..llm.nim_client import LLMError, ToolFormatError, Truncated, client, parse_json
from ..prompts import system_prompt

log = logging.getLogger(__name__)
#: A model that timed out or failed is skipped for this long, so every reply does not wait for it again.
REST_S = 300
_resting_until: dict[str, float] = {}


def _rest(model: str) -> None:
    import time
    _resting_until[model] = time.monotonic() + REST_S


def _resting(model: str) -> bool:
    import time
    return _resting_until.get(model, 0) > time.monotonic()


FINAL_NOW = ("Tool limit reached. Do not call tools. Answer now with ONLY the JSON object, using what the tools returned.")
JSON_ACTIONS = """Tools are available, but this model must ask for them in JSON. Reply with ONE JSON object and nothing else:
- to use a tool: {{"action": "tool", "tool": "<name>", "args": {{...}}}}
- to answer:     {{"action": "answer", ...the answer object described above...}}
Tools:
{tools}"""

M = TypeVar("M", bound=BaseModel)
SHORTER = ("Your last answer was too long and was cut off. Answer again with the same JSON shape, "
           "but keep every text field to one or two short sentences and every list to at most five items.")


class BaseAgent:
    """Subclasses set `name`, `prompt` (section number in AGENT_PROMPTS.md), `fast` and `max_tokens`."""

    name = "agent"
    prompt = 0
    fast = False
    # Room for the JSON answer. Detailed agents need more than a short reply; a cut-off answer is retried shorter.
    max_tokens = 3000

    @property
    def model(self) -> str:
        return settings.LLM_MODEL_FAST if self.fast else settings.LLM_MODEL

    async def ask(self, schema: type[M], user: str = "Reply with the JSON object now.", **values: object) -> M:
        """Calls the model and validates its reply. A reply that is cut off or invalid is retried once,
        with the problem explained; a bad reply is removed from the cache so Continue asks afresh."""
        messages = [{"role": "system", "content": system_prompt(self.prompt, **values)}, {"role": "user", "content": user}]
        budget = self.max_tokens
        for attempt in range(2):
            try:
                reply = await client.chat(messages, model=self.model, max_tokens=budget)
            except Truncated as exc:
                if attempt:
                    raise LLMError(f"The {self.name} agent's answer was too long twice. Press Continue to try again.") from exc
                messages = [*messages, {"role": "user", "content": SHORTER}]
                budget = int(budget * 1.5)
                continue
            try:
                return schema.model_validate(parse_json(reply))
            except (ValueError, ValidationError) as exc:
                await client.forget_chat(messages, model=self.model, max_tokens=budget)
                if attempt:
                    raise LLMError(f"The {self.name} agent's answer was not in the expected format, twice. Press Continue to try again.") from exc
                messages = [*messages, {"role": "assistant", "content": reply},
                            {"role": "user", "content": f"That reply was invalid: {str(exc)[:800]}\nReply again with ONLY the corrected JSON object."}]
        raise AssertionError("unreachable")

    async def run_tools(self, tc: Any, messages: list[dict[str, Any]], schema: type[M], max_tokens: int = 1500) -> M:
        """The tool loop. At most TOOL_MAX_ROUNDS model rounds and TOOL_MAX_CALLS tool calls, then a final answer
        without tools. Uses LLM_MODEL; if it cannot do tool calls, LLM_MODEL_TOOLS; if that fails too, a JSON
        "action" format this code parses. Every round goes through nim_client (cache, rate limit, retry)."""
        from ..tools.base import execute
        from ..tools.registry import specs_for
        specs = specs_for(tc.agent)
        if not specs:
            return await self._final(messages, schema, settings.LLM_MODEL, max_tokens)
        conversation = list(messages)  # tool results so far carry over to the next model, so nothing is paid for twice
        last: LLMError | None = None
        chain = [m for m in dict.fromkeys([settings.LLM_MODEL, settings.LLM_MODEL_TOOLS]) if not _resting(m)] or [settings.LLM_MODEL_TOOLS]
        tc.conversation = conversation  # kept so a reply can be revised once without running tools again
        for model in chain:
            tc.model = model
            try:
                return await self._native_loop(tc, conversation, specs, schema, model, max_tokens, execute)
            except ToolFormatError as exc:
                last = exc
                log.warning("Tool calls failed on %s (%s); trying the next way", model, exc)
            except LLMError as exc:  # slow, down or retired: rest this model for a while and try the next
                last = exc
                _rest(model)
                log.warning("%s did not answer a tool round (%s); trying the next model", model, exc)
        try:
            return await self._json_loop(tc, conversation, specs, schema, chain[-1], max_tokens, execute)
        except LLMError:
            raise last or LLMError("No model could answer with tools just now. Press Retry.")

    async def revise(self, tc: Any, previous: str, note: str, schema: type[M], max_tokens: int = 1500) -> M:
        """One more answer after the tool loop, with a correction from the server (no tools, one call)."""
        messages = [*(tc.conversation or []), {"role": "assistant", "content": previous},
                    {"role": "user", "content": note}]
        return await self._final(messages, schema, tc.model or settings.LLM_MODEL, max_tokens)

    async def _native_loop(self, tc, messages, specs, schema, model, max_tokens, execute) -> M:
        for _ in range(tc.max_rounds or settings.TOOL_MAX_ROUNDS):
            if tc.calls >= settings.TOOL_MAX_CALLS:
                break
            r = await client.chat_tools(messages, specs, model=model, max_tokens=max_tokens)
            if not r["tool_calls"]:
                return await self._parse_or_retry(messages, r["content"], schema, model, max_tokens)
            messages.append({"role": "assistant", "content": r["content"] or "", "tool_calls": [
                {"id": c["id"], "type": "function", "function": {"name": c["name"], "arguments": c["arguments"]}} for c in r["tool_calls"]]})
            for c in r["tool_calls"]:
                result = await execute(tc, c["name"], c["arguments"], settings.TOOL_MAX_CALLS)
                messages.append({"role": "tool", "tool_call_id": c["id"], "content": result})
        return await self._final([*messages, {"role": "user", "content": FINAL_NOW}], schema, model, max_tokens)

    async def _json_loop(self, tc, messages, specs, schema, model, max_tokens, execute) -> M:
        catalogue = "\n".join(f"- {s['function']['name']}: {s['function']['description']} Args: "
                               f"{json.dumps(s['function']['parameters'].get('properties', {}))}" for s in specs)
        messages = [{"role": "system", "content": messages[0]["content"] + "\n\n" + JSON_ACTIONS.format(tools=catalogue)}, *messages[1:]]
        for _ in range(tc.max_rounds or settings.TOOL_MAX_ROUNDS):
            if tc.calls >= settings.TOOL_MAX_CALLS:
                break
            reply = await client.chat_tools(messages, None, model=model, max_tokens=max_tokens)
            try:
                data = parse_json(reply["content"])
            except ValueError:
                return await self._parse_or_retry(messages, reply["content"], schema, model, max_tokens)
            if isinstance(data, dict) and data.get("action") == "tool":
                result = await execute(tc, str(data.get("tool", "")), data.get("args") or {}, settings.TOOL_MAX_CALLS)
                messages += [{"role": "assistant", "content": reply["content"]},
                             {"role": "user", "content": f"TOOL RESULT ({data.get('tool')}):\n{result}"}]
                continue
            if isinstance(data, dict):
                data.pop("action", None)
            return await self._parse_or_retry(messages, json.dumps(data), schema, model, max_tokens)
        return await self._final([*messages, {"role": "user", "content": FINAL_NOW}], schema, model, max_tokens)

    async def _final(self, messages, schema: type[M], model: str, max_tokens: int) -> M:
        """The answer without tools."""
        r = await client.chat_tools(messages, None, model=model, max_tokens=max_tokens)
        return await self._parse_or_retry(messages, r["content"], schema, model, max_tokens)

    async def _parse_or_retry(self, messages, content: str, schema: type[M], model: str, max_tokens: int) -> M:
        """Checks the final JSON; an invalid one is asked for once more with the error, without tools."""
        try:
            return schema.model_validate(parse_json(content))
        except (ValueError, ValidationError) as exc:
            again = [*messages, {"role": "assistant", "content": content or ""},
                     {"role": "user", "content": f"That reply was invalid: {str(exc)[:500]}\nReply again with ONLY the corrected JSON object."}]
            r = await client.chat_tools(again, None, model=model, max_tokens=max_tokens)
            try:
                return schema.model_validate(parse_json(r["content"]))
            except (ValueError, ValidationError) as exc2:
                raise LLMError(f"The {self.name} agent's answer was not in the expected format, twice. Press Retry.") from exc2
