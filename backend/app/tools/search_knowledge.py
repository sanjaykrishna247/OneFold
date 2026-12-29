"""search_knowledge(query, topic?): saved sources for this agent (its own passages plus shared ones),
filtered to the company's business type and state, with how fresh each passage is."""
from datetime import timedelta

from pydantic import BaseModel, Field

from ..config import settings
from ..models import now
from ..rag.retriever import checked_on, retrieve
from .base import Out, Tool, ToolContext


class Args(BaseModel):
    query: str = Field(min_length=2, max_length=200, description="The question or key words.")
    topic: str | None = Field(default=None, max_length=40, description="Optional topic such as gst, fssai, udyam, schemes.")


async def run(tc: ToolContext, a: Args) -> Out:
    company = tc.ctx.company
    query = f"{a.query} {a.topic or ''}".strip()
    chunks = await retrieve(query, k=5, agent=tc.agent, business_type=company.sector, state=company.state)
    tc.searched_knowledge = True
    if not chunks:
        return Out("Nothing relevant in saved sources.", f"searched saved sources: “{a.query}” (nothing found)")
    limit = timedelta(days=settings.SOURCE_STALE_DAYS)
    lines, stale = [], 0
    for c in chunks:
        tc.chunks[c.chunk_id] = c
        when = checked_on(c)
        fresh = bool(when and now() - when < limit)
        stale += not fresh
        date = when.date().isoformat() if when else "never checked"
        lines.append(f"{c.chunk_id} | {c.title} | {c.source_url} | checked {date} ({'fresh' if fresh else f'older than {settings.SOURCE_STALE_DAYS} days'})\n{c.text[:900]}")
    note = ("All passages are fresh." if not stale else
            f"{stale} of {len(chunks)} passages are older than {settings.SOURCE_STALE_DAYS} days or were never checked.")
    return Out(f"{note}\n\n" + "\n\n".join(lines), f"searched saved sources: “{a.query}” ({len(chunks)} found)")


TOOL = Tool("search_knowledge", "Search saved sources (official pages and the knowledge base) for this agent. Always the first step.",
            Args, run, "searched saved sources")
