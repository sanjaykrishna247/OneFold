"""Founder messages in the Boardroom: one reply per message, written by one agent, in the runner's queue.

post_message() saves the founder's line and either answers at once (unknown agent, empty after a mention,
no LLM call) or writes a "thinking" placeholder and queues a Job("message"). answer() runs that job:
  1. If nobody was named, the CEO picks the agent (a document the text names, else one small LLM call).
  2. A change request ("rewrite", "make it ...") files a NEW pending version of one document, which starts
     the usual approval flow (email, call). An approved document is never edited in place.
  3. Anything else gets a reply of at most 150 words from profile + approved documents + founder notes +
     the last 10 minutes. Compliance and Schemes answer only from retrieved sources, with citations.
The placeholder row becomes the reply, so a page refreshed mid-answer still shows it. A reply can never
approve, email or call: nothing on this path touches approvals."""
import asyncio
import logging
import re
from datetime import timedelta
from typing import Any

from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..agents.base import BaseAgent
from ..agents.compliance import keep_cites, sources_text
from ..agents.registry import AGENTS, WRITER
from ..config import settings
from ..db import Session
from ..fallback.templates import kit
from ..llm.nim_client import LLMError, client, parse_json
from ..models import AgentMessage, Company, Output, now
from ..prompts import system_prompt
from ..rag.retriever import retrieve
from . import routing
from .context import CompanyContext, summarise
from .routing import LABEL

log = logging.getLogger(__name__)

MESSAGE_LIMIT = 1000
DOUBLE_SEND_S = 5
BUSY = "Your team is busy right now. Retrying in 20 s."
DEMO = "Not available in demo mode."
SLOW = "NVIDIA's free tier is slow right now, so this reply stopped. Press Retry."
# A Boardroom reply gives up after this long, so the founder is never left watching a line that never finishes.
# With tools a reply may read a few official pages first, so it gets longer.
REPLY_DEADLINE_S = 60
TOOL_REPLY_DEADLINE_S = 120
NO_SOURCE = "That's not in my sources yet. Check the official portal, or ask a CA or lawyer."
PERSONA_NOTE = "Simulated feedback. Validate with real customers."
STAGE_LINES = ("proposal", "flag", "revision", "question", "note")

ROLE = {
    "ceo": "You keep the six-stage plan and every department pointed at the founder's goals.",
    "strategy": "You own the lean canvas, the first customer and positioning.",
    "compliance": "You own company type, registration, licences and yearly compliance. You answer only from SOURCES.",
    "marketing": "You own the brand brief, landing page copy and the 30-day launch plan.",
    "pitch": "You own the pitch kit: slides, elevator pitch and logo directions.",
    "customer_panel": "You speak for a panel of five simulated customers. Answer as the panel, in their voice.",
    "investor_panel": "You speak for a panel of three simulated early-stage investors. Be candid.",
    "scheme_matcher": "You match the company to government schemes. You answer only from SOURCES.",
}
RAG = {"compliance": None, "scheme_matcher": "schemes/"}
ROUTE_WORDS = [  # template mode: the CEO picks by keyword
    ("scheme_matcher", r"\b(scheme|grant|subsid|seed fund|startuptn)"),
    ("compliance", r"\b(gst|fssai|licen|legal|tax|privacy|register|registration|pvt|llp|trademark|udyam|dpiit|company type|law)"),
    ("pitch", r"\b(pitch|deck|slides|logo|elevator)"),
    ("investor_panel", r"\b(investor|funding|raise|valuation|vc|angel)"),
    ("marketing", r"\b(brand|tagline|instagram|social|ads?|advert|website|landing|launch|marketing|whatsapp)"),
    ("customer_panel", r"\b(would customers|customers think|buyers think|would people buy)"),
    ("strategy", r"\b(customer|market|competitor|pricing|price|canvas|positioning|niche|segment)"),
]


class ReplyOut(BaseModel):
    answer: str
    cites: list[str] = []


class RouterOut(BaseModel):
    agent: str
    reason: str = ""


class ReplyAgent(BaseAgent):
    """Prompt 14. Input: the agent's role, company profile with founder notes, approved documents, its own
    documents, the last 10 minutes and (Compliance, Schemes) retrieved sources. Output: answer + cited chunk ids."""
    name = "boardroom_reply"
    prompt = 14
    max_tokens = 900
    fast = True  # short replies use LLM_MODEL_FAST (CLAUDE.md section 4); documents keep the strong model


reply_agent = ReplyAgent()


def say(session, company_id: int, stage: str, agent: str, kind: str, text: str, output_id: int | None = None,
        meta: dict[str, Any] | None = None, client_key: str | None = None) -> AgentMessage:
    row = AgentMessage(company_id=company_id, stage=stage, agent=agent, kind=kind, text=text, output_id=output_id, meta=meta,
                       client_key=client_key)
    session.add(row)
    return row


def active_stage(company: Company) -> str:
    return next((s.key for s in company.stages if s.status == "active"), "grow")


async def recent_duplicate(session: AsyncSession, company_id: int, text: str, key: str | None) -> AgentMessage | None:
    """The same message sent again within 5 seconds (a double click), or with the same idempotency key."""
    since = now() - timedelta(seconds=DOUBLE_SEND_S)
    rows = await session.scalars(select(AgentMessage).where(AgentMessage.company_id == company_id, AgentMessage.agent == "founder",
                                                            AgentMessage.kind == "message").order_by(AgentMessage.id.desc()).limit(5))
    for row in rows:
        if key and row.client_key == key:
            return row
        created = row.created_at if row.created_at.tzinfo else row.created_at.replace(tzinfo=now().tzinfo)
        if row.text == text and created >= since:
            return row
    return None


def mention_names(agents: list[str]) -> str:
    return ", ".join(LABEL[a] for a in agents)


async def post_message(session: AsyncSession, company: Company, text: str, chips: list[str], key: str | None, busy: bool
                       ) -> tuple[AgentMessage, AgentMessage, bool]:
    """Saves the founder's message and the first line under it. Returns (message, line, is_duplicate).
    `busy` is True when a stage or an earlier message is still being worked on. Does not commit."""
    dup = await recent_duplicate(session, company.id, text, key)
    if dup is not None:
        line = await session.scalar(select(AgentMessage).where(AgentMessage.company_id == company.id, AgentMessage.id > dup.id)
                                    .order_by(AgentMessage.id).limit(1))
        return dup, line or dup, True
    r = routing.route(text, chips)
    stage = active_stage(company)
    meta = {"mentions": ([r.agent] if r.agent else []) + r.also, "also": r.also, "handoff_from": r.handoff_from,
            "route_text": r.text, "agent": r.agent}
    message = say(session, company.id, stage, "founder", "message", text, meta=meta, client_key=key)
    await session.flush()
    if r.answer:
        line = say(session, company.id, stage, "system", "system", r.answer, meta={"reply_to": message.id})
    else:
        speaker = r.agent or "ceo"
        wait = f"{LABEL[speaker]} will reply after the current task." if busy else f"{LABEL[speaker]} is preparing an answer…"
        line = say(session, company.id, stage, speaker, "thinking", wait,
                   meta={"reply_to": message.id, "state": "queued" if busy else "thinking", "also": r.also})
    await session.flush()
    return message, line, False


# ---- The job ----

async def answer(placeholder_id: int) -> None:
    """Runner job: turns one placeholder into the reply. Any failure leaves the founder's message saved
    and the placeholder marked failed, with a Retry button on the page."""
    async with Session() as s:
        line = await s.get(AgentMessage, placeholder_id)
        if line is None or line.kind != "thinking":
            return
        message = await s.get(AgentMessage, (line.meta or {}).get("reply_to"))
        if message is None:
            return
        from .runner import load_context
        ctx = await load_context(s, line.company_id)
        line.text, line.meta = f"{LABEL.get(line.agent, 'CEO')} is preparing an answer…", {**(line.meta or {}), "state": "thinking"}
        await s.commit()
        try:
            deadline = TOOL_REPLY_DEADLINE_S if settings.TOOLS_ENABLED and settings.ai_enabled else REPLY_DEADLINE_S
            await asyncio.wait_for(write_answer(s, ctx, message, line), deadline)
        except TimeoutError:
            await s.rollback()
            await mark_failed(placeholder_id, SLOW, f"no reply within {deadline} s")
            return
        except LLMError as exc:
            await s.rollback()
            await mark_failed(placeholder_id, DEMO if settings.DEMO_MODE else BUSY, str(exc))
            return
        except Exception:  # noqa: BLE001  the founder's message must survive any bug in the reply
            log.exception("Boardroom reply %s failed", placeholder_id)
            await s.rollback()
            await mark_failed(placeholder_id, "Something went wrong while writing the reply. Press Retry.", "")
            return
        await s.commit()


async def mark_failed(placeholder_id: int, text: str, detail: str) -> None:
    async with Session() as s:
        line = await s.get(AgentMessage, placeholder_id)
        if line is not None:
            line.kind, line.text = "failed", text
            line.meta = {**(line.meta or {}), "state": "failed", "detail": detail[:300], "retry": not settings.DEMO_MODE}
            await s.commit()


async def write_answer(s: AsyncSession, ctx: CompanyContext, message: AgentMessage, line: AgentMessage) -> None:
    meta = message.meta or {}
    text = meta.get("route_text") or message.text
    agent = meta.get("agent")
    reason = None
    routed = (line.meta or {}).get("route_question")
    if routed:  # the CEO handed this question on with route_to_agent: this department answers it
        agent, text = line.agent, routed
    if agent is None:
        agent, reason = await pick_agent(ctx, text)
        line.agent = agent
    reply: dict[str, Any] = {}
    if routing.is_change_request(text):
        reply = await change_document(s, ctx, agent, text) or {}
    if not reply:
        reply = await write_reply(ctx, agent, routed or message.text, text, message_id=message.id, line_id=line.id)
        await s.commit()  # end this session's read before writing: tools wrote to the database meanwhile
    extra = {"routed_by": "ceo", "reason": reason} if reason else {}
    if meta.get("handoff_from") or routed:
        extra["handoff_from"] = meta.get("handoff_from") or "ceo"
    if agent == "customer_panel":
        extra["disclaimer"] = PERSONA_NOTE
    line.kind, line.text, line.output_id = "reply", reply["text"], reply.get("output_id")
    line.meta = {**(line.meta or {}), "state": "done", "cites": reply.get("cites", []), **reply.get("meta", {}), **extra}
    if routing.is_lasting_fact(message.text):
        message.meta = {**meta, "offer_note": True}


async def pick_agent(ctx: CompanyContext, text: str) -> tuple[str, str]:
    """Nobody named: a document the text names decides; else one small LLM call (template mode: keywords).
    An invalid router reply means the CEO answers."""
    kinds = routing.documents_named(text)
    if len(kinds) == 1 and routing.is_change_request(text):
        owner = WRITER[kinds[0]][0]
        return owner, f"{LABEL[owner]} wrote that document."
    if not settings.ai_enabled:
        lower = text.lower()
        agent = next((a for a, rx in ROUTE_WORDS if re.search(rx, lower)), "ceo")
        return agent, "" if agent == "ceo" else f"This is {LABEL[agent]}'s area."
    messages = [{"role": "system", "content": system_prompt(15)}, {"role": "user", "content": f"Message: {text}\nReply with the JSON object now."}]
    raw = await client.chat(messages, model=settings.LLM_MODEL_FAST, max_tokens=200)
    try:
        out = RouterOut.model_validate(parse_json(raw))
    except (ValueError, ValidationError):
        return "ceo", ""
    agent = out.agent.strip().lower()
    return (agent, out.reason.strip()[:160]) if agent in LABEL else ("ceo", "")


# ---- Replies ----

def first_work_stage(ctx: CompanyContext, agent: str) -> tuple[str, str] | None:
    """(stage label, "documents" or "work") for an agent that has done nothing yet and whose stage has not started."""
    if agent == "ceo" or any(o.agent == agent for o in ctx.outputs):
        return None
    script = kit(ctx.company)["script"]
    for stage in ctx.stages:
        lines = [ln for ln in script[stage.key] if ln["agent"] == agent]
        if lines:
            if stage.status != "locked":
                return None
            return stage.label, "documents" if any(ln.get("files") for ln in lines) else "work"
    return None


def minutes_text(ctx: CompanyContext, n: int = 10) -> str:
    said = [m for m in ctx.messages if m.kind not in ("thinking", "failed")][-n:]
    return "\n".join(f"{'Founder' if m.agent == 'founder' else LABEL.get(m.agent, m.agent)}: {m.text[:300]}" for m in said) or "(none yet)"


def not_yet_line(ctx: CompanyContext, agent: str) -> str:
    later = first_work_stage(ctx, agent)
    if not later:
        return ""
    label, what = later
    return f"My {what} come{'s' if what == 'work' else ''} in the {label} stage."


async def write_reply(ctx: CompanyContext, agent: str, full_text: str, text: str, message_id: int | None = None,
                      line_id: int | None = None) -> dict[str, Any]:
    if settings.ai_enabled and settings.TOOLS_ENABLED:
        return await reply_with_tools_for(ctx, agent, full_text, text, message_id, line_id)
    chunks = []
    if agent in RAG:
        chunks = await retrieve(text, k=4, prefix=RAG[agent])
        if not chunks:
            return {"text": NO_SOURCE, "cites": []}
    limit = routing.words_limit(text)
    later = not_yet_line(ctx, agent)
    if settings.ai_enabled:
        own = "\n".join(summarise(o, 600) for o in ctx.outputs if o.agent == agent) or "(none yet)"
        hint = f"\nYou have filed nothing yet. Say in one sentence: \"{later}\"" if later else ""
        r = await reply_agent.ask(ReplyOut, user=f"Founder's message: {full_text}\nReply with the JSON object now.",
                                  agent=LABEL[agent], role=ROLE[agent] + hint, company_profile=ctx.profile(),
                                  approved_summary=ctx.approved_summary(), own_documents=own, recent_minutes=minutes_text(ctx),
                                  retrieved_chunks=sources_text(chunks) if chunks else "(none needed for this question)", word_limit=limit)
        answer_text = routing.trim_words(r.answer, limit)
        if later and later.split(" in the ")[-1].rstrip(".") not in answer_text:
            answer_text = f"{answer_text} {later}"
        return {"text": answer_text, "cites": keep_cites(r.cites, chunks)}
    return template_reply(ctx, agent, text, chunks, later)


async def reply_with_tools_for(ctx: CompanyContext, agent: str, full_text: str, text: str, message_id: int | None,
                               line_id: int | None) -> dict[str, Any]:
    """The reply with tools (tools/turn.py). Legal and Scheme matcher find their sources with search_knowledge
    and, when needed, official pages; nothing is retrieved for them up front."""
    from ..tools.turn import reply_with_tools
    limit = routing.words_limit(text)
    later = not_yet_line(ctx, agent)
    own = "\n".join(summarise(o, 600) for o in ctx.outputs if o.agent == agent) or "(none yet)"
    hint = f"\nYou have filed nothing yet. Say in one sentence: \"{later}\"" if later else ""
    values = dict(agent=LABEL[agent], role=ROLE[agent] + hint, company_profile=ctx.profile(), approved_summary=ctx.approved_summary(),
                  own_documents=own, recent_minutes=minutes_text(ctx), word_limit=limit,
                  retrieved_chunks="(none given up front: use your tools)")
    out = await reply_with_tools(ctx, agent, full_text, values, message_id=message_id, line_id=line_id)
    answer_text = routing.trim_words(out["text"], limit)
    if later and later.split(" in the ")[-1].rstrip(".") not in answer_text:
        answer_text = f"{answer_text} {later}"
    return {**out, "text": answer_text}


def template_reply(ctx: CompanyContext, agent: str, text: str, chunks: list, later: str) -> dict[str, Any]:
    """Without an NVIDIA key: the closest passage from sources or from the agent's own documents."""
    from ..api.advisors import GREETING, best_sentences, first_sentences
    if chunks:
        return {"text": f"From “{chunks[0].title}”: {first_sentences(chunks[0].text)}", "cites": [chunks[0].source_id]}
    if agent == "ceo":
        pending = [o for o in ctx.outputs if o.approval == "pending"]
        stage = next((s for s in ctx.stages if s.status == "active"), None)
        where = f"We are in the {stage.label} stage. " if stage else "Every stage is done. "
        waiting = f"{len(pending)} {'document waits' if len(pending) == 1 else 'documents wait'} for your decision. " if pending else ""
        return {"text": f"{where}{waiting}Name a department, like @Marketing, and they will answer from their own documents.", "cites": []}
    mine = [o for o in ctx.outputs if o.agent == agent]
    steps = lambda o: " ".join(f"{str(s).strip().rstrip('.')}." for s in o.content.get("how", []))  # noqa: E731
    texts = [o.content.get("why", "") for o in mine] + [steps(o) for o in mine]
    found = best_sentences(text, texts)
    body = found or f"{GREETING.get(agent, '')} My documents do not cover that yet. Add an NVIDIA key for full answers."
    return {"text": " ".join(x for x in (body.strip(), later) if x), "cites": []}


# ---- Change requests ----

def current_by_kind(ctx: CompanyContext) -> dict[str, Output]:
    latest: dict[str, Output] = {}
    for o in ctx.outputs:
        if o.kind not in latest or o.id > latest[o.kind].id:
            latest[o.kind] = o
    return latest


def change_target(ctx: CompanyContext, agent: str, text: str) -> tuple[str, Any]:
    """("one", Output) | ("which", [titles]) | ("later", message) | ("none", None)."""
    current = current_by_kind(ctx)
    templates = kit(ctx.company)["documents"]
    mine = [k for k, (writer, _) in WRITER.items() if writer == agent] if agent != "ceo" else list(WRITER)
    named = routing.documents_named(text, mine)
    filed = [k for k in named if k in current]
    if len(filed) == 1:
        return "one", current[filed[0]]
    if len(filed) > 1:
        return "which", [current[k].title for k in filed]
    if named:
        t = templates[named[0]]
        stage = next(s for s in ctx.stages if s.key == t["stage"])
        when = "which has not started yet" if stage.status == "locked" else "and it has not been filed yet"
        return "later", f"The {t['title']} comes in the {stage.label} stage, {when}. I'll write it then, with your notes, so nothing is created now."
    own = [current[k] for k in mine if k in current]
    if agent == "ceo" or not own:
        return "none", None
    if len(own) == 1:
        return "one", own[0]
    return "which", [o.title for o in own]


async def change_document(s: AsyncSession, ctx: CompanyContext, agent: str, text: str) -> dict[str, Any] | None:
    """Files a new pending version of one document, or asks which one, or explains why it cannot yet.
    Returns None when the message turns out not to be about a document."""
    kind, found = change_target(ctx, agent, text)
    if kind == "none":
        return None
    if kind == "which":
        return {"text": "Which document should I change? " + "; ".join(found) + ". Name one and I'll file a new version.",
                "meta": {"ask_which": found}}
    if kind == "later":
        return {"text": found}
    old: Output = found
    if not settings.ai_enabled:
        return {"text": f"I can only rewrite the {old.title} once an NVIDIA key is added. Until then, open it and use Edit.",
                "output_id": old.id}
    writer, task = WRITER[old.kind]
    docs, _ = await AGENTS[writer].run(ctx, task, feedback=f"The founder asked for this change in the Boardroom: {text}")
    new = file_version(s, old, docs[old.kind])
    await s.flush()
    return {"text": f"I've filed version {new.version} of the {old.title} for your approval.", "output_id": new.id,
            "meta": {"filed_version": new.version, "title": old.title}}


def file_version(s: AsyncSession, old: Output, content: dict[str, Any]) -> Output:
    """A new row, pending. An approved old row stays until this one is approved (services/approval.py);
    an old row that was never approved is replaced at once."""
    keep_approved = old.approval == "approved"
    new = Output(company_id=old.company_id, kind=old.kind, stage=old.stage, agent=old.agent, segment=old.segment, title=old.title,
                 content=content, version=old.version + 1, approval="pending", source="ai", done_steps=[],
                 history=[*old.history, {"version": old.version, "content": old.content, "saved_at": now().isoformat()}],
                 replaces_id=old.id if keep_approved else old.replaces_id)  # always points at the approved version, if any
    if not keep_approved:
        old.superseded = True
    s.add(new)
    return new


__all__ = ["post_message", "answer", "MESSAGE_LIMIT"]
