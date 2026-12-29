"""search_company_memory(query): this company's approved documents, founder notes and recent minutes."""
from sqlalchemy import select

from ..db import Session
from ..models import AgentMessage, FounderNote, Output
from ..orchestrator.context import summarise
from ..rag.retriever import words
from .base import Out, Tool, ToolContext
from pydantic import BaseModel, Field


class Args(BaseModel):
    query: str = Field(min_length=2, max_length=200, description="What to look for, in a few words.")


async def run(tc: ToolContext, a: Args) -> Out:
    async with Session() as s:
        docs = (await s.scalars(select(Output).where(Output.company_id == tc.company_id, Output.approval == "approved"))).all()
        notes = (await s.scalars(select(FounderNote).where(FounderNote.company_id == tc.company_id, FounderNote.active.is_(True)))).all()
        lines = (await s.scalars(select(AgentMessage).where(AgentMessage.company_id == tc.company_id,
                                                            AgentMessage.kind.in_(("proposal", "flag", "revision", "note", "reply", "message")))
                                 .order_by(AgentMessage.id.desc()).limit(40))).all()
    items: list[tuple[str, str]] = []
    for o in docs:
        items.append((f"{tc.cite('document', o.title, f'/documents/{o.id}')} | approved document | {o.title}", summarise(o, 700)))
    items += [(f"Founder note ({n.tag or 'note'})", n.text) for n in notes]
    items += [(f"Minutes, {m.agent}", m.text[:400]) for m in lines]
    asked = set(words(a.query))
    scored = sorted(items, key=lambda it: -len(asked & set(words(it[0] + " " + it[1]))))
    best = [it for it in scored[:5] if asked & set(words(it[0] + " " + it[1]))]
    if not best:
        return Out("Nothing in this company's documents, notes or minutes matches that.", f"searched company memory: “{a.query}”")
    return Out("\n\n".join(f"{h}\n{t}" for h, t in best), f"searched company memory: “{a.query}”")


TOOL = Tool("search_company_memory", "Search this company's approved documents, the founder's notes and recent Boardroom minutes.",
            Args, run, "searched company memory")
