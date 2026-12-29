"""Helpers that turn agent JSON into the document blocks the frontend shows."""
import re
from typing import Any


def heading(text: str) -> dict: return {"type": "heading", "text": text}
def text(value: str, cites: list[str] | None = None) -> dict: return {"type": "text", "text": value, **({"cites": cites} if cites else {})}
def items(values: list[str]) -> dict: return {"type": "list", "items": [v for v in values if v]}
def table(head: list[str], rows: list[list[Any]]) -> dict: return {"type": "table", "head": head, "rows": [[str(c) for c in r] for r in rows]}
def steps(values: list[dict]) -> dict: return {"type": "steps", "items": values}


def markdown(md: str) -> list[dict]:
    """A small Markdown reader: headings, bullet lists and paragraphs."""
    out: list[dict] = []
    bullets: list[str] = []
    para: list[str] = []

    def flush() -> None:
        if bullets:
            out.append(items(bullets.copy())); bullets.clear()
        if para:
            out.append(text(" ".join(para))); para.clear()

    for line in md.splitlines():
        line = line.strip()
        if not line:
            flush()
        elif line.startswith("#"):
            flush(); out.append(heading(line.lstrip("# ").strip()))
        elif re.match(r"^([-*]|\d+\.)\s+", line):
            if para:
                out.append(text(" ".join(para))); para.clear()
            bullets.append(re.sub(r"^([-*]|\d+\.)\s+", "", line))
        else:
            para.append(re.sub(r"\*\*(.*?)\*\*", r"\1", line))
    flush()
    return out


def content(why: str, how: list[str], blocks: list[dict], data: Any = None) -> dict:
    out = {"why": why, "how": how, "blocks": [b for b in blocks if b.get("text") or b.get("items") or b.get("rows") or b.get("cells")]}
    if data is not None:
        out["data"] = data
    return out
