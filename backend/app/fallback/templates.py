"""Template kit: the documents, Boardroom script, pitch and personas used when no NVIDIA key is set,
filled with the founder's own details. Content is exported from the original design in content.json."""
import json
import re
from copy import deepcopy
from functools import lru_cache
from pathlib import Path
from typing import Any

SENTINEL = 1_000_000_000


@lru_cache
def content() -> dict[str, Any]:
    return json.loads((Path(__file__).parent / "content.json").read_text(encoding="utf-8"))


def inr(amount: float) -> str:
    """Rupees with Indian digit grouping, such as ₹1,50,000."""
    n = int(round(amount))
    digits = str(abs(n))
    if len(digits) > 3:
        head, tail, groups = digits[:-3], digits[-3:], []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        digits = ",".join(groups) + "," + tail
    return ("-" if n < 0 else "") + "₹" + digits


def _share(budget: float, part: float) -> str:
    return inr(round(budget * part / 500) * 500)


def _fill(value: Any, replacements: list[tuple[str, str]]) -> Any:
    if isinstance(value, str):
        for old, new in replacements:
            value = value.replace(old, new)
        return value
    if isinstance(value, list):
        return [_fill(v, replacements) for v in value]
    if isinstance(value, dict):
        return {k: _fill(v, replacements) for k, v in value.items()}
    return value


def kit(company: Any) -> dict[str, Any]:
    """Everything a company's template run needs, with placeholders replaced."""
    data = content()
    if company.is_sample:
        sample = data["sample"]
        food = data["starter"]["food"]
        return {"documents": {d["id"]: d for d in sample["documents"]}, "script": sample["script"],
                "pitch": sample["pitch"], "personas": food["personas"], "replies": food["replies"],
                "questions": food["questions"]}
    starter = data["starter"][company.sector]
    local = company.state.strip().lower() == "tamil nadu"
    replacements = [(_share(SENTINEL, p), _share(company.budget_inr, p)) for p in (0.45, 0.2, 0.15)]
    replacements += [(inr(SENTINEL), inr(company.budget_inr)), ("{name}", company.name), ("{founder}", company.founder_name),
                     ("{idea}", company.idea), ("{city}", company.city), ("{state}", company.state),
                     ("{team}", str(company.team_size))]
    docs = deepcopy(starter["documents_local" if local else "documents_other"])
    return {"documents": {d["id"]: d for d in _fill(docs, replacements)}, "script": _fill(starter["script"], replacements),
            "pitch": _fill(starter["pitch"], replacements), "personas": starter["personas"], "replies": starter["replies"],
            "questions": starter["questions"]}


TOPICS = {
    "price": re.compile(r"\b(price|pay|cost|cheap|expensive|rupees?|rs|discount|offer|plan|subscription)\b|₹", re.I),
    "trust": re.compile(r"\b(trust|safe|quality|healthy|ingredients?|label|data|privacy|secure|proof|believe|stop)\b", re.I),
    "access": re.compile(r"\b(deliver\w*|shop|store|where|buy from|online|app|set ?up|support|learn|easy|use)\b", re.I),
}


def topic_of(question: str) -> str:
    return next((t for t, rx in TOPICS.items() if rx.search(question)), "general")
