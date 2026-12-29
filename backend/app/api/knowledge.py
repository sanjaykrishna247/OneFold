"""Knowledge page: saved sources, Firecrawl credit use (overall and web_search), and refreshing old official pages."""
from datetime import timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import get_session
from ..models import KnowledgeChunk, now
from ..rag.retriever import checked_on
from ..tools import official
from ..tools.base import ToolError

router = APIRouter()


def _source_rows(chunks: list[KnowledgeChunk]) -> list[dict]:
    limit = timedelta(days=settings.SOURCE_STALE_DAYS)
    by_source: dict[str, dict] = {}
    for c in chunks:
        row = by_source.setdefault(c.source_id, {
            "id": c.source_id, "title": c.title.split(":")[0], "url": c.source_url, "origin": c.origin or "file",
            "agent": c.agent or "all", "business_type": c.business_type, "state": c.state, "passages": 0, "checked": None, "stale": True})
        row["passages"] += 1
        when = checked_on(c)
        if when:
            row["checked"] = when.date().isoformat()
            row["stale"] = now() - when >= limit
    return sorted(by_source.values(), key=lambda r: (r["origin"] != "live", r["title"].lower()))


@router.get("/api/knowledge")
async def knowledge(session: AsyncSession = Depends(get_session)):
    chunks = list((await session.scalars(select(KnowledgeChunk))).all())
    return {"sources": _source_rows(chunks), "usage": await official.usage(), "stale_days": settings.SOURCE_STALE_DAYS,
            "cache_days": settings.PAGE_CACHE_DAYS, "domains": list(official.official_domains())}


@router.post("/api/knowledge/refresh")
async def refresh(session: AsyncSession = Depends(get_session)):
    """Re-reads saved official pages older than SOURCE_STALE_DAYS, within the credit guard, and re-saves changed ones."""
    from ..tools.base import ToolContext
    from ..tools.save_to_knowledge import run as save
    from ..tools.save_to_knowledge import Args
    cutoff = now() - timedelta(days=settings.SOURCE_STALE_DAYS)
    rows = (await session.execute(select(KnowledgeChunk.source_url, KnowledgeChunk.agent, func.min(KnowledgeChunk.fetched_at))
                                  .where(KnowledgeChunk.origin == "live").group_by(KnowledgeChunk.source_url, KnowledgeChunk.agent))).all()
    old = [(url, agent) for url, agent, at in rows if at is None or (at if at.tzinfo else at.replace(tzinfo=cutoff.tzinfo)) < cutoff]
    refreshed, stopped = [], None
    for url, agent in old:
        try:
            await official.fetch_page(url, None, tool="refresh", force=True)
            await save(ToolContext(company_id=0, agent=agent or "compliance", ctx=None, question=""), Args(url=url))
            refreshed.append(url)
        except ToolError as exc:
            stopped = str(exc)
            if "paused" in stopped or "off" in stopped:
                break
    message = (f"Refreshed {len(refreshed)} of {len(old)} official sources." if old else
               f"Every saved official source is under {settings.SOURCE_STALE_DAYS} days old.")
    return {"refreshed": refreshed, "old": len(old), "message": f"{message} {stopped}" if stopped else message,
            "usage": await official.usage()}
