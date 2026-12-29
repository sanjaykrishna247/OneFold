"""Builds a company's file: its stages and the JSON the frontend reads."""
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..fallback.templates import content, kit
from ..models import AgentMessage, Company, Output, Stage
from .health_score import health_score

LINE_LABEL = {"flag": "Raises a flag", "question": "Asks a question", "note": "Shares a note", "proposal": "Proposes", "revision": "Revises"}


def iso(value) -> str | None:
    return value.isoformat() if value else None


def new_stages(company: Company) -> list[Stage]:
    script = kit(company)["script"]
    return [Stage(key=s["key"], label=s["label"], goal=s["goal"], focus=[], order=i, status="active" if i == 0 else "locked",
                  played=0, total=len(script[s["key"]])) for i, s in enumerate(content()["stages"])]


def welcome(company: Company) -> str:
    return (f"Welcome, {company.founder_name}. We will take this one desk at a time. First, the Planner puts the whole business on one page. "
            "You approve every document before the file moves on.")


def agenda(company: Company, stage: Stage) -> list[dict[str, Any]]:
    templates = kit(company)
    return [{"agent": line["agent"], "kind": line["kind"], "done": i < stage.played,
             "title": templates["documents"][line["files"]]["title"] if line.get("files") else LINE_LABEL.get(line["kind"], "Speaks")}
            for i, line in enumerate(templates["script"][stage.key])]


def output_json(o: Output) -> dict[str, Any]:
    return {"id": o.id, "kind": o.kind, "stage": o.stage, "agent": o.agent, "segment": o.segment, "title": o.title, "content": o.content,
            "version": o.version, "approval": o.approval, "founder_note": o.founder_note, "approved_at": iso(o.approved_at),
            "history": o.history, "done_steps": o.done_steps, "source": o.source, "created_at": iso(o.created_at)}


def message_json(m: AgentMessage) -> dict[str, Any]:
    return {"id": m.id, "stage": m.stage, "agent": m.agent, "kind": m.kind, "text": m.text, "output_id": m.output_id, "meta": m.meta or {},
            "created_at": iso(m.created_at)}


async def outputs_of(session: AsyncSession, company_id: int) -> list[Output]:
    return list((await session.scalars(select(Output).where(Output.company_id == company_id, Output.superseded.is_(False)).order_by(Output.id))).all())


async def company_json(session: AsyncSession, company: Company) -> dict[str, Any]:
    outputs = await outputs_of(session, company.id)
    return {
        "id": company.id, "name": company.name, "founder_name": company.founder_name, "idea": company.idea, "sector": company.sector,
        "city": company.city, "state": company.state, "team_size": company.team_size, "budget_inr": company.budget_inr,
        "is_sample": company.is_sample, "welcome_note": company.welcome_note, "created_at": iso(company.created_at),
        "running": company.running, "paused": company.paused, "mode": "ai" if settings.ai_enabled else "template",
        "health": health_score(outputs),
        "stages": [{"key": s.key, "label": s.label, "goal": s.goal, "focus": s.focus, "status": s.status, "played": s.played,
                    "total": s.total, "agenda": agenda(company, s)} for s in company.stages],
    }


def unlock_next(company: Company, outputs: list[Output], stage_key: str) -> str | None:
    """Marks a stage done and opens the next one when the stage has finished and every document is approved.
    Returns the CEO's note for the minutes, or None."""
    stages = list(company.stages)
    index = next(i for i, s in enumerate(stages) if s.key == stage_key)
    stage = stages[index]
    docs = [o for o in outputs if o.stage == stage_key]
    if stage.status == "done" or stage.played < stage.total or not docs or any(o.approval != "approved" for o in docs):
        return None
    stage.status = "done"
    if index + 1 < len(stages):
        stages[index + 1].status = "active"
        return f"{stage.label} is approved. The file moves to {stages[index + 1].label}."
    return "Every stage is approved. Your company file is complete."
