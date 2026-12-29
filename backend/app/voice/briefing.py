"""The call briefing, built from the database at the moment of the call. Nothing is cached or invented:
the oldest waiting document is briefed in 5 to 8 points from its own content.

Input: a company and whether that document was emailed. Output: the facts dict, the four spoken parts
(pending_items, next_steps, how_to, script) and the numbered document_points for Bolna."""
from typing import Any

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import Company, Output
from ..services.health_score import health_score
from .base import now, utc
from .points import DEPARTMENT, document_points

CLOSING_EMAIL = "For a clearer view, open the document in the app, or in the email I sent you."
CLOSING_APP = "For a clearer view, open it in the app."
QUESTION = "Do you want to approve it, hear more, or should I call you later?"
NUMBERS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"]


class BriefingOut(BaseModel):
    pending_items: str
    next_steps: str
    how_to: str
    script: str


def minutes_ago(output: Output) -> int:
    return max(0, int((now() - utc(output.created_at)).total_seconds() // 60))


def waited(minutes: int) -> str:
    if minutes < 1:
        return "just filed"
    if minutes < 90:
        return f"waiting {minutes} minute{'s' if minutes != 1 else ''}"
    hours = round(minutes / 60)
    return f"waiting {hours} hour{'s' if hours != 1 else ''}"


async def pending_outputs(session: AsyncSession, company_id: int) -> list[Output]:
    """Waiting documents, oldest first. Read fresh every time, so an approved document is never briefed."""
    rows = await session.scalars(select(Output).where(Output.company_id == company_id, Output.approval == "pending", Output.superseded.is_(False)).order_by(Output.created_at, Output.id))
    return list(rows)


async def build_facts(session: AsyncSession, company: Company, emailed: bool = False) -> dict[str, Any]:
    outputs = list(await session.scalars(select(Output).where(Output.company_id == company.id, Output.superseded.is_(False))))
    pending = sorted((o for o in outputs if o.approval == "pending"), key=lambda o: (utc(o.created_at), o.id))
    stages = list(company.stages)
    active = next((s for s in stages if s.status == "active"), None)
    after = stages[stages.index(active) + 1].label if active and stages.index(active) + 1 < len(stages) else None
    doc = pending[0] if pending else None
    next_steps = [f"Approve the {doc.title}"] if doc else []
    if doc and active and after:
        next_steps.append(f"then the {after} stage opens")
    elif active and not doc:
        next_steps.append(f"Continue the {active.label} stage")
    return {
        "founder_name": company.founder_name, "company_name": company.name,
        "stage": active.label if active else "Complete", "health_score": health_score(outputs)["overall"],
        "pending": [{"id": o.id, "title": o.title, "department": DEPARTMENT.get(o.agent, o.agent), "waiting": waited(minutes_ago(o))} for o in pending],
        "briefed": {"id": doc.id, "title": doc.title, "points": document_points(doc)} if doc else None,
        "more_waiting": max(0, len(pending) - 1), "emailed": emailed, "next_steps": next_steps,
    }


def closing(facts: dict[str, Any]) -> str:
    return CLOSING_EMAIL if facts.get("emailed") else CLOSING_APP


def numbered(points: list[str]) -> str:
    return "\n".join(f"{i}. {p}" for i, p in enumerate(points, 1))


def briefing(facts: dict[str, Any]) -> BriefingOut:
    """The spoken briefing. The closing line always comes last, then the question."""
    doc, pending = facts["briefed"], facts["pending"]
    items = f"{pending[0]['title']}, {pending[0]['waiting']}" if pending else "nothing right now"
    if facts["more_waiting"]:
        items += f"; plus {facts['more_waiting']} more waiting in the app"
    steps = "; ".join(facts["next_steps"])
    how = (f"Open Approvals in the app, read the {doc['title']}, then tap Approve or Ask for changes. {closing(facts)}" if doc
           else "Open the Boardroom in the app and press Continue.")
    if not doc:
        script = (f"Hi {facts['founder_name']}, this is your CEO agent from OneFold. {facts['company_name']} is in the {facts['stage']} stage, "
                  f"with company health at {facts['health_score']} out of 100. Nothing is waiting for your approval. Next: {steps}.")
        return BriefingOut(pending_items=items, next_steps=steps, how_to=how, script=script)
    spoken = " ".join(f"{NUMBERS[i]}: {p}" for i, p in enumerate(doc["points"]))
    more = f" Plus {facts['more_waiting']} more waiting in the app." if facts["more_waiting"] else ""
    script = (f"Hi {facts['founder_name']}, this is your CEO agent from OneFold. {facts['company_name']} is in the {facts['stage']} stage, "
              f"with company health at {facts['health_score']} out of 100. The {doc['title']} is waiting for your approval, {pending[0]['waiting']}. "
              f"Here it is in short. {spoken}{more} {closing(facts)} {QUESTION}")
    return BriefingOut(pending_items=items, next_steps=steps, how_to=how, script=script)


def bolna_variables(facts: dict[str, Any]) -> dict[str, str]:
    """The `user_data` for Bolna: the seven original variables plus document_points, all from `facts`.
    The closing line ("For a clearer view…") is the last sentence of how_to."""
    plain = briefing(facts)
    doc = facts["briefed"]
    points = numbered(doc["points"]) if doc else "Nothing is waiting for approval."
    if doc and facts["more_waiting"]:
        points += f"\nPlus {facts['more_waiting']} more waiting in the app."
    return {"founder_name": facts["founder_name"], "company_name": facts["company_name"], "stage": facts["stage"],
            "health_score": str(facts["health_score"]), "pending_items": plain.pending_items, "next_steps": plain.next_steps,
            "how_to": plain.how_to, "document_points": points}
