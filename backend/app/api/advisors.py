"""Ask (RAG chat), customer personas, schemes and sources."""
import re

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..agents.base import BaseAgent
from ..agents.compliance import sources_text
from ..agents.customer_panel import PersonaVoice
from ..agents.schemas import ChatReply
from ..config import settings
from ..db import get_session
from ..fallback.templates import content, kit, topic_of
from ..llm.nim_client import LLMError
from ..models import KnowledgeChunk, Output, Persona
from ..orchestrator.runner import load_context
from ..rag.retriever import retrieve
from ..orchestrator.context import summarise
from ..rag.retriever import words
from ..schemas import Ask
from ..services import scheme_rules
from .companies import get_company

router = APIRouter(tags=["advisors"])


class ChatAgent(BaseAgent):
    name = "chat"
    prompt = 11


def first_sentences(text: str, n: int = 3) -> str:
    return " ".join(re.split(r"(?<=[.!?])\s+", text.strip())[:n])


@router.get("/api/sources")
async def sources(session: AsyncSession = Depends(get_session)):
    """Official sources the documents cite, from knowledge/*.md, with the date someone last checked them."""
    found = {}
    for c in await session.scalars(select(KnowledgeChunk)):
        title = c.title.split(":")[0]
        found.setdefault(c.source_id, {"id": c.source_id, "title": title, "source_url": c.source_url, "verified_on": c.verified_on})
    for key, s in content()["sources"].items():
        found.setdefault(key, s)
    return found


@router.post("/api/companies/{company_id}/chat")
async def chat(company_id: int, body: Ask, session: AsyncSession = Depends(get_session)):
    company = await get_company(session, company_id)
    chunks = await retrieve(body.q, k=4)
    if not chunks:
        return {"answer": "This is not in the knowledge base yet, so I will not guess. Check the official portal or ask a CA.", "cites": [], "found": False}
    if settings.ai_enabled:
        ctx = await load_context(session, company.id)
        try:
            r = await ChatAgent().ask(ChatReply, agent="Legal", company_profile=ctx.profile(), retrieved_chunks=sources_text(chunks), question=body.q)
            allowed = {c.chunk_id: c.source_id for c in chunks}
            cites = list(dict.fromkeys(allowed[i] for i in r.cites if i in allowed))
            return {"answer": r.answer, "cites": cites, "found": bool(cites)}
        except LLMError as exc:
            return {"answer": f"{exc} Here is the closest passage instead: {first_sentences(chunks[0].text)}", "cites": [chunks[0].source_id], "found": True}
    best = chunks[0]
    return {"answer": f"From “{best.title}”: {first_sentences(best.text)}", "cites": list(dict.fromkeys(c.source_id for c in chunks[:2])), "found": True}


AGENT_NAMES = {"ceo": "CEO", "strategy": "Planner", "compliance": "Legal and compliance", "marketing": "Marketing", "pitch": "Pitch",
               "customer_panel": "Customer panel", "scheme_matcher": "Scheme matcher", "investor_panel": "Investor panel"}
GREETING = {
    "ceo": "I plan the six stages and keep every department on your notes.", "strategy": "I write your canvas and positioning.",
    "compliance": "I answer from official sources only.", "marketing": "I handle your brand, page and launch plan.",
    "pitch": "I prepare your slides and logos.", "customer_panel": "We are five simulated buyers.",
    "scheme_matcher": "I compare you with government schemes.", "investor_panel": "We ask the hard questions.",
}


def best_sentences(question: str, texts: list[str], n: int = 2) -> str:
    """Template mode: the sentences from this department's own documents that share the most words with the question."""
    asked = set(words(question))
    sentences = [s.strip() for t in texts for s in re.split(r"(?<=[.!?])\s+", t) if len(s.split()) > 4]
    ranked = sorted(sentences, key=lambda s: -len(asked & set(words(s))))
    good = [s for s in ranked[:n] if asked & set(words(s))]
    return " ".join(good)


@router.post("/api/companies/{company_id}/agents/{agent}/chat")
async def agent_chat(company_id: int, agent: str, body: Ask, session: AsyncSession = Depends(get_session)):
    """A private conversation with one department. It answers from its own documents and, for Legal
    and Schemes, from the knowledge base with sources."""
    if agent not in AGENT_NAMES:
        raise HTTPException(404, "There is no such department.")
    company = await get_company(session, company_id)
    ctx = await load_context(session, company.id)
    mine = [o for o in ctx.outputs if o.agent == agent]
    chunks = await retrieve(body.q, k=4, prefix="schemes/" if agent == "scheme_matcher" else None) if agent in ("compliance", "scheme_matcher") else []
    if settings.ai_enabled and settings.TOOLS_ENABLED:
        from ..orchestrator.messages import reply_with_tools_for
        try:
            out = await reply_with_tools_for(ctx, agent, body.q, body.q, None, None)
            return {"answer": out["text"], "cites": out["cites"], "links": out["meta"]["links"], "tools": out["meta"]["tools"], "source": "ai"}
        except LLMError as exc:
            return {"answer": f"I could not answer just now. {exc}", "cites": [], "source": "error"}
    if settings.ai_enabled:
        own = "\n".join(summarise(o, 700) for o in mine) or "(no documents yet)"
        try:
            r = await ChatAgent().ask(ChatReply, agent=AGENT_NAMES[agent], company_profile=f"{ctx.profile()}\nYour documents:\n{own}",
                                      retrieved_chunks=sources_text(chunks) if chunks else "(none needed for this department)", question=body.q)
            allowed = {c.chunk_id: c.source_id for c in chunks}
            return {"answer": r.answer, "cites": list(dict.fromkeys(allowed[i] for i in r.cites if i in allowed)), "source": "ai"}
        except LLMError as exc:
            return {"answer": f"I could not answer just now. {exc}", "cites": [], "source": "error"}
    if chunks:
        return {"answer": f"From “{chunks[0].title}”: {first_sentences(chunks[0].text)}", "cites": [chunks[0].source_id], "source": "template"}
    texts = [o.content.get("why", "") for o in mine] + [" ".join(map(str, o.content.get("how", []))) for o in mine]
    found = best_sentences(body.q, texts)
    if found:
        return {"answer": found, "cites": [], "source": "template"}
    if not mine:
        return {"answer": f"{GREETING[agent]} I have not filed anything for {company.name} yet, so I have nothing to go on. Ask me again after my stage runs.", "cites": [], "source": "template"}
    titles = ", ".join(o.title for o in mine)
    return {"answer": f"{GREETING[agent]} My documents ({titles}) do not cover that. Add an NVIDIA key for full answers, or ask me about what is in them.", "cites": [], "source": "template"}


async def personas_of(session: AsyncSession, company) -> list[dict]:
    saved = list((await session.scalars(select(Persona).where(Persona.company_id == company.id).order_by(Persona.id))).all())
    if saved:
        return [{"id": f"db{p.id}", **{k: p.profile[k] for k in ("name", "age", "context")}} for p in saved]
    return kit(company)["personas"]


@router.get("/api/companies/{company_id}/personas")
async def personas(company_id: int, session: AsyncSession = Depends(get_session)):
    return await personas_of(session, await get_company(session, company_id))


@router.post("/api/companies/{company_id}/personas/ask")
async def ask_personas(company_id: int, body: Ask, session: AsyncSession = Depends(get_session)):
    company = await get_company(session, company_id)
    people = await personas_of(session, company)
    if settings.ai_enabled:
        voice = PersonaVoice()
        out = []
        for p in people:
            try:
                r = await voice.answer(p, company.business_summary or company.idea, body.q)
                out.append({"persona": p, "answer": r.answer, "would_buy": r.would_buy})
            except LLMError as exc:
                out.append({"persona": p, "answer": f"(No answer: {exc})", "would_buy": "maybe"})
        return out
    replies = kit(company)["replies"][topic_of(body.q)]
    return [{"persona": p, **replies[i % len(replies)]} for i, p in enumerate(people)]


@router.get("/api/companies/{company_id}/schemes")
async def schemes(company_id: int, session: AsyncSession = Depends(get_session)):
    company = await get_company(session, company_id)
    report = (await session.scalars(select(Output).where(Output.company_id == company_id, Output.kind == "scheme-report", Output.superseded.is_(False)).order_by(Output.id))).first()
    if report and isinstance(report.content.get("data"), list):
        return report.content["data"]
    if company.is_sample:
        return content()["sample"]["schemes"]
    return scheme_rules.match(company)
