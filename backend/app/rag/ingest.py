"""Turns knowledge/*.md into chunks: split by heading (~500 words, 80 overlap), embed when a key is set."""
import re
from pathlib import Path
from typing import Any

from sqlalchemy import delete

from ..config import settings
from ..db import Session
from ..llm.nim_client import LLMError, client
from ..models import KnowledgeChunk

TODO = re.compile(r"^TODO:.*$", re.M)


def front_matter(text: str) -> tuple[dict[str, str], str]:
    match = re.match(r"---\n(.*?)\n---\n", text, re.S)
    if not match:
        return {}, text
    meta = dict(line.split(":", 1) for line in match.group(1).splitlines() if ":" in line)
    return {k.strip(): v.strip() for k, v in meta.items()}, text[match.end():]


def chunk(text: str, size: int = 500, overlap: int = 80) -> list[tuple[str, str]]:
    """(heading, text) pieces. Long sections are cut into overlapping windows of words."""
    pieces = []
    for section in re.split(r"(?m)^(?=## )", text):
        lines = section.strip().splitlines()
        if not lines:
            continue
        heading = lines[0].lstrip("# ").strip() if lines[0].startswith("#") else ""
        body = TODO.sub("", "\n".join(lines[1:] if heading else lines)).strip()
        words = body.split()
        if not words:
            continue
        for start in range(0, len(words), size - overlap):
            pieces.append((heading, " ".join(words[start:start + size])))
            if start + size >= len(words):
                break
    return pieces


# A file's folder says whose knowledge it is: knowledge/schemes/ belongs to the Scheme matcher; files at the top
# are shared ("all"). Adding knowledge/compliance/ later needs no schema change, only an entry here.
FOLDER_AGENT = {"schemes": "scheme_matcher"}


def terms_of(text: str) -> list[str]:
    from .retriever import words
    return words(text)


def read_knowledge(folder: Path | None = None) -> list[dict[str, Any]]:
    folder = folder or settings.KNOWLEDGE_DIR
    rows = []
    for path in sorted(folder.rglob("*.md")):
        meta, body = front_matter(path.read_text(encoding="utf-8"))
        if not meta.get("id"):
            continue
        rel = path.relative_to(folder)
        top = rel.parts[0] if len(rel.parts) > 1 else ""
        for i, (heading, text) in enumerate(chunk(body)):
            title = f"{meta.get('title', path.stem)}: {heading}" if heading else meta.get("title", path.stem)
            terms = terms_of(f"{title} {text}")
            rows.append({"chunk_id": f"{meta['id']}#{i}", "source_id": meta["id"], "source_file": str(rel), "title": title,
                         "text": text, "source_url": meta.get("source_url", ""), "verified_on": meta.get("verified_on") or None,
                         "agent": meta.get("agent") or FOLDER_AGENT.get(top, "all"), "business_type": meta.get("business_type") or None,
                         "state": meta.get("state") or None, "topic": top or meta["id"], "origin": "file",
                         "terms": " ".join(terms), "term_count": len(terms), "position": i})
    return rows


async def ingest(embed: bool | None = None) -> int:
    """Replaces the chunks that came from knowledge/*.md. Pages agents saved from official sites (origin "live") stay."""
    rows = read_knowledge()
    vectors: list[list[float]] | None = None
    if embed if embed is not None else settings.ai_enabled:
        try:
            vectors = await client.embed([f"{r['title']}\n{r['text']}" for r in rows], "passage")
        except LLMError:
            vectors = None
    async with Session() as s:
        await s.execute(delete(KnowledgeChunk).where((KnowledgeChunk.origin == "file") | (KnowledgeChunk.origin.is_(None))))
        for i, row in enumerate(rows):
            s.add(KnowledgeChunk(**row, embedding=vectors[i] if vectors else None, embedding_model=settings.EMBED_MODEL if vectors else None))
        await s.commit()
    return len(rows)


async def retag_files() -> int:
    """Gives chunks stored before the tag columns existed their tags (agent, business type, state, topic, terms),
    in place, so their embeddings stay. Runs at startup; does nothing once every file chunk is tagged."""
    from sqlalchemy import select
    rows = {r["chunk_id"]: r for r in read_knowledge()}
    changed = 0
    async with Session() as s:
        for c in await s.scalars(select(KnowledgeChunk).where(KnowledgeChunk.terms.is_(None))):
            row = rows.get(c.chunk_id)
            if row is None or (c.origin or "file") != "file":
                continue
            for key in ("agent", "business_type", "state", "topic", "terms", "term_count", "position"):
                setattr(c, key, row[key])
            c.origin = "file"
            changed += 1
        await s.commit()
    return changed
