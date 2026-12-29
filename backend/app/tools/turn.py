"""One agent turn with tools: a Boardroom or Ask reply (reply_with_tools) or source research before a stage
document (research). Builds the tool prompt, runs BaseAgent.run_tools, then maps what the answer cites to
source chips and links, dropping any id the tools did not return."""
import logging
import re
from typing import Any

from pydantic import BaseModel

from ..config import settings
from ..db import Session
from ..llm.nim_client import LLMError
from ..models import AgentMessage
from ..prompts import system_prompt
from .base import ToolContext
from .permissions import SOURCE_BOUND, allowed
from .registry import REGISTRY

log = logging.getLogger(__name__)

NOT_IN_SOURCES = "That's not in my sources yet. Check the official portal, or ask a CA or lawyer."

#: When each agent should reach for its tools (goes into prompt 17 as {agent_rules}).
RULES: dict[str, str] = {
    "ceo": "- Use list_pending_documents and get_stage_status before saying what waits or what is next.\n"
           "- If the question clearly belongs to one department, call route_to_agent once and say you have handed it on.\n"
           "- schedule_callback only when the founder asks to be called back.",
    "strategy": "- Use calculate for every price, margin or money figure; never do sums in your head.\n"
                "- search_company_memory for what was already decided; ask_customer_panel once if customer opinion helps.\n"
                "- web_search at most once, for market facts; say the figure is from the web.",
    "compliance": "- ALWAYS call search_knowledge first for any legal or government question.\n"
                  "- Go online only if nothing relevant is saved, or the saved passages are older than 90 days or never checked:\n"
                  "  official_search, then fetch_official_page, then save_to_knowledge for each page you rely on.\n"
                  "- A search result you have not read (an O id) is a lead, not a source: read it first, or leave it out.\n"
                  "- Cite every claim with a chunk id or page id (official URL and date fetched). If no source covers it,\n"
                  f"  answer exactly: \"{NOT_IN_SOURCES}\"",
    "marketing": "- search_company_memory for the approved brand brief and positioning before suggesting copy.\n"
                 "- ask_customer_panel once to test a line; generate_image at most three times, only when asked for visuals.\n"
                 "- web_search at most once; say the fact is from the web.",
    "pitch": "- get_document and search_company_memory for the facts on slides; calculate any figure.\n"
             "- match_schemes for funding slides; generate_image only when asked for visuals.",
    "customer_panel": "- get_document to read what you are reacting to. Speak as simulated customers.",
    "investor_panel": "- get_document to read the pitch; calculate to check the numbers. Be candid.",
    "scheme_matcher": "- ALWAYS call search_knowledge first. Go online only if nothing relevant or fresh is saved:\n"
                      "  official_search, fetch_official_page, save_to_knowledge.\n"
                      "- Name only schemes that appear in a passage or page you cite. A search result you have not read\n"
                      "  (an O id) is a lead, not a source: read it with fetch_official_page first, or leave it out.\n"
                      "- Registrations and licences (FSSAI, GST, Udyam) are not schemes; mention them only as a step to qualify.\n"
                      "- Never state an amount, deadline or criterion that is not in a cited source.\n"
                      f"  If no source covers it, answer exactly: \"{NOT_IN_SOURCES}\"",
}

PROGRESS = {
    "search_knowledge": "is checking saved sources", "official_search": "is searching official sites",
    "fetch_official_page": "is reading an official page", "map_official_site": "is looking through an official site",
    "save_to_knowledge": "is saving the source", "web_search": "is searching the web", "calculate": "is working out the numbers",
    "ask_customer_panel": "is asking the customer panel", "generate_image": "is drawing an image",
    "search_company_memory": "is checking the company file", "get_document": "is reading a document",
    "list_pending_documents": "is checking what waits for you", "get_stage_status": "is checking the stages",
    "get_company_profile": "is checking the company profile", "file_document_version": "is filing a new version",
    "route_to_agent": "is handing the question on", "schedule_callback": "is setting a call back", "match_schemes": "is checking schemes",
}
LABELS = {"ceo": "CEO", "strategy": "Planner", "compliance": "Legal", "marketing": "Marketing", "pitch": "Pitch",
          "customer_panel": "Customer panel", "investor_panel": "Investor panel", "scheme_matcher": "Scheme matcher"}


def tools_prompt(agent: str) -> str:
    names = allowed(agent)
    listing = "\n".join(f"- {n}: {REGISTRY[n].description}" for n in names if n in REGISTRY)
    return system_prompt(17, shared_rules=False, tool_list=listing, agent_rules=RULES.get(agent, ""))


def progress_writer(line_id: int | None, agent: str):
    """Updates the "preparing an answer" line while a tool runs, so the minutes and the office can show it."""
    if line_id is None:
        return None

    async def write(tool: str) -> None:
        try:
            async with Session() as s:
                line = await s.get(AgentMessage, line_id)
                if line is None or line.kind != "thinking":
                    return
                line.text = f"{LABELS.get(agent, agent)} {PROGRESS.get(tool, 'is working')}…"
                line.meta = {**(line.meta or {}), "tool": tool, "tool_label": line.text}
                await s.commit()
        except Exception:  # noqa: BLE001  progress is a nicety
            log.debug("progress update failed", exc_info=True)
    return write


def plain(text: str) -> str:
    """The minutes are plain prose: drop markdown bold, headings and bullet marks a model may add."""
    text = re.sub(r"\*\*(.+?)\*\*|__(.+?)__", lambda m: m.group(1) or m.group(2), text.strip())
    text = re.sub(r"(?m)^\s{0,3}#{1,6}\s+", "", text)
    return re.sub(r"(?m)^\s*[-*•]\s+", "", text).strip()


ACRONYM = re.compile(r"\b[A-Z][A-Z0-9]{2,}\b")


def unsupported_names(text: str, read: str) -> set[str]:
    """Scheme and law short names (PMFME, CGTMSE) in the reply that appear in nothing the agent read or cited."""
    seen = re.sub(r"\(?(https?://|www\.)\S+", " ", read).upper()  # a link in a footer is not a statement
    return {a for a in ACRONYM.findall(text) if a not in seen}


def keep_supported(text: str, read: str) -> str:
    """Drops each line or sentence that names a scheme or law short name no cited source mentions."""
    missing = unsupported_names(text, read)
    if not missing:
        return text
    parts = re.split(r"(?<=[.!?])\s+|\n+", text)
    kept = [p for p in parts if p.strip() and not (set(ACRONYM.findall(p)) & missing)]
    return " ".join(kept).strip()


REVISE = ("These names are not in any source you cited this turn: {names}. Rewrite the reply without them, keeping "
          "everything your cited sources do support, or say they are not in your sources yet. Reply with the JSON object only.")


def cited(tc: ToolContext, ids: list[str], agent: str) -> tuple[list[str], list[dict[str, Any]]]:
    """resolve_cites, minus unread search results for Legal and Scheme matcher (a lead is not a source)."""
    sources, links = resolve_cites(tc, ids)
    if agent in SOURCE_BOUND:
        links = [x for x in links if x["kind"] != "official"]
    return sources, links


def read_text(tc: ToolContext, ctx: Any, sources: list[str], links: list[dict[str, Any]]) -> str:
    """Everything the cited sources say, plus the company's own words, for the support check."""
    return " ".join([*(f"{c.title} {c.text}" for c in tc.chunks.values() if c.source_id in sources),
                     *(f"{tc.citables[x['id']].title} {tc.citables[x['id']].text}" for x in links),
                     ctx.company.idea or "", ctx.company.city or "", ctx.company.state or ""])


def resolve_cites(tc: ToolContext, ids: list[str]) -> tuple[list[str], list[dict[str, Any]]]:
    """Cited ids -> (source ids for the existing source chips, links for pages and web results).
    Ids the tools did not return this turn are dropped."""
    sources, links = [], []
    for raw in ids:
        cid = str(raw).strip()
        if cid in tc.chunks:
            sources.append(tc.chunks[cid].source_id)
        elif cid in tc.citables:
            c = tc.citables[cid]
            links.append({"id": c.id, "title": c.title, "url": c.url, "kind": c.kind, "date": c.date})
    return list(dict.fromkeys(sources)), list({x["id"]: x for x in links}.values())


async def reply_with_tools(ctx: Any, agent: str, full_text: str, values: dict[str, Any], *, message_id: int | None = None,
                           line_id: int | None = None) -> dict[str, Any]:
    """A reply that may use tools. `values` fill prompt 14. Returns {"text", "cites", "output_id"?, "meta"}."""
    from ..orchestrator.messages import ReplyOut, reply_agent
    tc = ToolContext(company_id=ctx.company.id, agent=agent, question=full_text, message_id=message_id, ctx=ctx,
                     progress=progress_writer(line_id, agent))
    system = system_prompt(14, **values) + "\n\n" + tools_prompt(agent)
    messages = [{"role": "system", "content": system},
                {"role": "user", "content": f"Founder's message: {full_text}\nUse tools if they help, then reply with the JSON object."}]
    max_tokens = 2500 if agent == "pitch" else 1500
    r = await reply_agent.run_tools(tc, messages, ReplyOut, max_tokens=max_tokens)
    sources, links = cited(tc, r.cites, agent)
    text = plain(r.answer)
    if agent in SOURCE_BOUND:  # a scheme or law named in no cited source is not guessed
        missing = unsupported_names(text, read_text(tc, ctx, sources, links))
        if missing:  # one rewrite, then anything still unsupported is dropped
            try:
                r = await reply_agent.revise(tc, r.model_dump_json(), REVISE.format(names=", ".join(sorted(missing))),
                                             ReplyOut, max_tokens)
                sources, links = cited(tc, r.cites, agent)
                text = plain(r.answer)
            except LLMError:
                log.warning("Revision of an unsourced %s reply failed; dropping the unsourced lines", agent)
        text = keep_supported(text, read_text(tc, ctx, sources, links)) or NOT_IN_SOURCES
    if agent in SOURCE_BOUND and not (sources or links) and len(text.split()) > 25:
        text = NOT_IN_SOURCES  # a legal or scheme answer with no source it may rely on
    meta: dict[str, Any] = {"tools": tc.log, "links": links}
    out: dict[str, Any] = {"text": text, "cites": sources, "meta": meta}
    if tc.filed:
        out["output_id"] = tc.filed["output_id"]
        meta.update({"filed_version": tc.filed["version"], "title": tc.filed["title"]})
    if tc.routed:
        meta["routed_to"] = tc.routed
    return out


class Research(BaseModel):
    covered: bool = False
    saved_urls: list[str] = []
    gaps: list[str] = []


async def research(ctx: Any, agent: str, topic: str) -> list[dict[str, Any]]:
    """Before Legal or Scheme matcher writes a stage document: make sure saved sources cover the topic,
    fetching official pages only when needed. Never fails the stage; returns the tool log."""
    from ..orchestrator.messages import reply_agent
    if not (settings.TOOLS_ENABLED and settings.ai_enabled and settings.firecrawl_ready):
        return []
    tc = ToolContext(company_id=ctx.company.id, agent=agent, question=topic, ctx=ctx, max_rounds=3)
    system = system_prompt(18, agent=LABELS[agent], topic=topic, company_profile=ctx.profile()) + "\n\n" + tools_prompt(agent)
    try:
        await reply_agent.run_tools(tc, [{"role": "system", "content": system},
                                         {"role": "user", "content": "Check the sources now."}], Research)
    except LLMError as exc:
        log.warning("Source research for %s stopped: %s", agent, exc)
    return tc.log
