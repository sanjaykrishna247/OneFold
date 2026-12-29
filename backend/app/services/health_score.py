"""Company Health Score. Deterministic on purpose, so it can be explained (AGENT_PROMPTS.md)."""
from typing import Any

SEGMENTS = [("strategy", "Strategy"), ("legal", "Legal"), ("marketing", "Marketing"), ("governance", "Governance")]
# Documents each department must have approved, the same for every company.
REQUIRED = {"strategy": 2, "legal": 3, "marketing": 3, "governance": 3}


def health_score(outputs: list[Any]) -> dict[str, Any]:
    segments = []
    for key, label in SEGMENTS:
        approved = sum(1 for o in outputs if o.segment == key and o.approval == "approved")
        required = REQUIRED[key]
        segments.append({"key": key, "label": label, "approved": approved, "required": required,
                         "points": 25 * min(approved, required) / required})
    return {"overall": round(sum(s["points"] for s in segments)), "segments": segments}
