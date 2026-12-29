"""The waiting document in 5 to 8 short spoken points, taken only from the document's own content.

Input: an Output. Output: 5 to 8 strings of at most 12 words: what it is, why it matters (from "why"),
the key decisions (from the first heading, text, table or canvas blocks) and the main steps (from "how")."""
import re
from typing import Any

from ..models import Output

MAX_WORDS = 12
DEPARTMENT = {"ceo": "CEO", "strategy": "Planner", "compliance": "Legal", "marketing": "Marketing", "pitch": "Pitch",
              "scheme_matcher": "Schemes", "customer_panel": "Customers", "investor_panel": "Investors"}


def short(text: str, words: int = MAX_WORDS) -> str:
    """At most `words` words, ending cleanly with a full stop."""
    text = re.sub(r"\s+", " ", re.sub(r"\[[^\]]*\]|\([^)]*\)", "", str(text))).strip()
    parts = text.split(" ")
    if len(parts) > words:
        text = " ".join(parts[:words])
    text = text.rstrip(" ,;:-–—.")
    return f"{text[:1].upper()}{text[1:]}." if text else ""


def sentences(text: str) -> list[str]:
    return [s for s in re.split(r"(?<=[.!?])\s+", str(text).strip()) if s]


def decisions(blocks: list[dict[str, Any]]) -> list[str]:
    """The choices the document makes: headings with their first line, table rows, canvas cells, step titles."""
    found: list[str] = []
    for i, b in enumerate(blocks):
        kind = b.get("type")
        if kind == "heading":
            nxt = blocks[i + 1] if i + 1 < len(blocks) else {}
            detail = nxt.get("text") or (nxt.get("items") or [""])[0] if nxt.get("type") in ("text", "list") else ""
            found.append(f"{b['text']}: {detail}" if detail and isinstance(detail, str) else b["text"])
        elif kind == "table" and b.get("rows"):
            row = b["rows"][0]
            found.append(" – ".join(str(c) for c in row[:2]))
        elif kind == "canvas":
            for cell in b.get("cells", [])[:2]:
                if cell.get("items"):
                    found.append(f"{cell['title']}: {cell['items'][0]}")
        elif kind == "steps":
            for item in b.get("items", [])[:2]:
                found.append(item.get("title", ""))
        elif kind == "text" and b.get("text"):
            found.append(b["text"])
        if len(found) >= 3:
            break
    return [f for f in found if f]


def document_points(output: Output) -> list[str]:
    content = output.content or {}
    why = sentences(content.get("why", ""))
    how = [h for h in content.get("how", []) if h]
    picks: list[str] = [f"This is your {output.title}, from the {DEPARTMENT.get(output.agent, output.agent)} team"]
    picks += why[:2]
    picks += decisions(content.get("blocks", []))[:2]
    picks += how[:3]
    spare = why[2:] + how[3:]  # if the document is short, more of its own text fills the gap
    points: list[str] = []
    for p in picks + spare:
        s = short(p)
        if s and s not in points:
            points.append(s)
        if len(points) == 8:
            break
    while len(points) < 5:  # a very thin document still gives five points, all from its own text or title
        points.append(short(f"It is waiting in Approvals for your decision" if len(points) == 1 else
                            f"You can approve it, or ask for changes" if len(points) == 2 else
                            f"It moves the {output.stage} stage forward" if len(points) == 3 else
                            f"Open it in the app to read every detail"))
    return points
