"""save_to_knowledge(url): chunk and embed an official page into this agent's saved sources, tagged with the
source URL, the fetch time, the agent and the company's business type and state. Unchanged pages are skipped."""
import hashlib

from pydantic import BaseModel, Field
from sqlalchemy import delete, select

from ..config import settings
from ..db import Session
from ..llm.nim_client import LLMError, client
from ..models import KnowledgeChunk
from ..rag.ingest import chunk, terms_of
from . import official
from .base import Out, Tool, ToolContext

#: Tags for what a page applies to. A page about a Tamil Nadu scheme is tagged with the state; most are India-wide.
STATE_HOSTS = {"tn.gov.in": "Tamil Nadu", "startuptn.in": "Tamil Nadu"}
FOOD_HOSTS = ("fssai.gov.in",)


class Args(BaseModel):
    url: str = Field(min_length=8, max_length=500, description="An official URL already read with fetch_official_page.")


def tags_for(url: str, tc: ToolContext) -> dict[str, str | None]:
    host = official.host_of(url)
    state = next((st for h, st in STATE_HOSTS.items() if host == h or host.endswith("." + h)), None)
    food = any(host == h or host.endswith("." + h) for h in FOOD_HOSTS)
    return {"agent": tc.agent, "state": state, "business_type": "food" if food else None}


async def run(tc: ToolContext, a: Args) -> Out:
    page, _ = await official.fetch_page(a.url, tc.company_id, tool="save_to_knowledge")
    title = official.short_title(page.title, page.url)
    source_id = "live-" + hashlib.sha1(page.url.encode()).hexdigest()[:10]
    async with Session() as s:
        old = (await s.scalars(select(KnowledgeChunk).where(KnowledgeChunk.source_url == page.url,
                                                             KnowledgeChunk.agent == tc.agent))).all()
        if old and all(c.content_hash == page.content_hash for c in old):
            for c in old:  # unchanged page: it was just checked, so it is fresh again
                c.fetched_at, c.verified_on = page.fetched_at, page.fetched_at.date().isoformat()
                tc.chunks[c.chunk_id] = c
            await s.commit()
            return Out(f"Already saved and unchanged: {title} ({len(old)} passages, id {source_id}).", f"already saved: {title}")
        if old:
            await s.execute(delete(KnowledgeChunk).where(KnowledgeChunk.source_url == page.url, KnowledgeChunk.agent == tc.agent))
        pieces = chunk(official.relevant(page.markdown, tc.question or title, 40_000), size=350, overlap=50)[:40]
        vectors = None
        if settings.ai_enabled:
            try:
                vectors = await client.embed([f"{title}: {h}\n{t}" for h, t in pieces], "passage")
            except LLMError:
                vectors = None
        tags = tags_for(page.url, tc)
        prefix = "" if tc.agent == "compliance" else f"{tc.agent}-"
        sid = f"{prefix}{source_id}"[:40]
        rows = []
        for i, (heading, text) in enumerate(pieces):
            terms = terms_of(f"{title} {heading} {text}")
            row = KnowledgeChunk(chunk_id=f"{sid}#{i}", source_id=sid, source_file=f"live/{official.host_of(page.url)}",
                                 title=f"{title}: {heading}" if heading else title, text=text, source_url=page.url,
                                 verified_on=page.fetched_at.date().isoformat(), embedding=vectors[i] if vectors else None,
                                 embedding_model=settings.EMBED_MODEL if vectors else None, origin="live", fetched_at=page.fetched_at,
                                 content_hash=page.content_hash, topic=official.host_of(page.url).split(".")[0],
                                 terms=" ".join(terms), term_count=len(terms), position=i, **tags)
            s.add(row)
            rows.append(row)
        await s.commit()
    for r in rows:
        tc.chunks[r.chunk_id] = r
    return Out(f"Saved {len(rows)} passages from {title} as {sid}. Cite them by chunk id, such as {sid}#0.",
               f"saved to knowledge: {title}")


TOOL = Tool("save_to_knowledge", "Keep an official page you read in saved sources, so later answers can use it without credits.",
            Args, run, "saved a page to knowledge")
