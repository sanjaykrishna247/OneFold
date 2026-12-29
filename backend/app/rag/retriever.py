"""Finds the knowledge chunks for a question: vector search when embeddings exist, word overlap otherwise."""
import math
import re
from collections import Counter
from datetime import datetime, timezone

from sqlalchemy import select

from ..db import Session
from ..llm.nim_client import LLMError, client
from ..models import KnowledgeChunk

STOP = set("a an the and or of to in on for is are be do does i my we our you your it this that what which how can should with from at by as".split())


def words(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in STOP and len(w) > 1]


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    return dot / ((math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))) or 1)


def in_scope(c: KnowledgeChunk, agent: str | None, business_type: str | None, state: str | None) -> bool:
    """A NULL tag (or "all") means the passage applies to everyone."""
    return ((agent is None or c.agent in (None, "all", agent))
            and (business_type is None or c.business_type in (None, business_type))
            and (state is None or c.state is None or c.state.lower() == state.lower()))


def checked_on(c: KnowledgeChunk) -> datetime | None:
    """When the passage was last checked: its fetch time, or the verified_on date of a knowledge file."""
    if c.fetched_at:
        return c.fetched_at if c.fetched_at.tzinfo else c.fetched_at.replace(tzinfo=timezone.utc)
    if c.verified_on:
        try:
            return datetime.fromisoformat(c.verified_on).replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


async def retrieve(question: str, k: int = 4, prefix: str | None = None, agent: str | None = None,
                   business_type: str | None = None, state: str | None = None) -> list[KnowledgeChunk]:
    """Best passages for a question. `prefix` limits to files under a folder; `agent`, `business_type` and
    `state` limit to passages tagged for them (or for everyone)."""
    async with Session() as s:
        query = select(KnowledgeChunk)
        if prefix:
            query = query.where(KnowledgeChunk.source_file.startswith(prefix))
        chunks = [c for c in (await s.scalars(query)).all() if in_scope(c, agent, business_type, state)]
    if not chunks:
        return []
    if all(c.embedding for c in chunks):
        try:
            [q] = await client.embed([question], "query")
            ranked = sorted(chunks, key=lambda c: cosine(q, c.embedding), reverse=True)
            return [c for c in ranked[:k] if cosine(q, c.embedding) > 0.2]
        except LLMError:
            pass
    asked = Counter(words(question))
    if not asked:
        return []
    docs = [Counter(words(f"{c.title} {c.text}")) for c in chunks]
    idf = {w: math.log(1 + len(chunks) / (1 + sum(1 for d in docs if w in d))) for w in asked}
    scored = [(sum(idf[w] * min(d[w], 3) for w in asked), c) for d, c in zip(docs, chunks)]
    best = max(score for score, _ in scored)
    # Keep chunks that share meaningful words with the question, near the best match.
    return [c for score, c in sorted(scored, key=lambda x: -x[0])[:k] if score >= 1.2 and score >= best * 0.5]
