"""Companies, stages, the Boardroom and its live stream."""
import asyncio
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sse_starlette.sse import EventSourceResponse

from ..config import settings
from ..db import Session, get_session
from ..fallback.templates import kit
from ..models import AgentMessage, CallLog, CallSettings, Company, FounderNote, Output, now
from ..orchestrator.runner import Job, runner, say
from ..schemas import CompanyIn, CompanyPatch, NewCompanyIn, Pause
from ..services.files import company_json, message_json, new_stages, unlock_next, welcome
from ..voice.base import indian_mobile

router = APIRouter(prefix="/api/companies", tags=["companies"])

SAMPLE = CompanyIn(name="Organic Millet Co.", founder_name="Arun", idea="Roasted millet snacks in familiar Tamil flavours, sold direct to families",
                   sector="food", city="Coimbatore", state="Tamil Nadu", team_size=2, budget_inr=200000)


async def get_company(session: AsyncSession, company_id: int) -> Company:
    company = await session.get(Company, company_id)
    if company is None:
        raise HTTPException(404, "This company file does not exist. Open a new one.")
    return company


EMAIL_ERROR = "Enter a valid email, like name@example.com"
CONTACT = {"email", "phone", "call_opt_in", "email_opt_in"}


def clean_email(raw: str | None) -> str | None:
    """Trimmed and lowercased, then checked with pydantic's EmailStr. Empty means no email."""
    value = (raw or "").strip().lower()
    if not value:
        return None
    try:
        return TypeAdapter(EmailStr).validate_python(value)
    except ValidationError as exc:
        raise HTTPException(422, EMAIL_ERROR) from exc


@router.post("")
async def create(body: NewCompanyIn, session: AsyncSession = Depends(get_session)):
    email = clean_email(body.email)
    try:
        phone = indian_mobile(body.phone or "")
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    if body.call_opt_in and not phone:
        raise HTTPException(422, "Add your mobile number to get calls when approvals wait.")
    if body.email_opt_in and not email:
        raise HTTPException(422, "Add your email to get documents for approval by email.")
    company = Company(**body.model_dump(exclude=CONTACT), is_sample=False, email=email, phone_e164=phone or None)
    company.welcome_note = welcome(company)
    company.stages = new_stages(company)
    session.add(company)
    await session.flush()
    # Call settings start from the form; a real phone call when Bolna is set up, else the in-app call.
    session.add(CallSettings(company_id=company.id, phone_e164=phone, opted_in=body.call_opt_in, email_opt_in=body.email_opt_in,
                             provider="bolna" if phone and settings.bolna_ready else "browser"))
    await session.commit()
    if settings.ai_enabled:
        await runner.submit(Job("plan", company.id))
    return await company_json(session, company)


@router.post("/sample")
async def open_sample(session: AsyncSession = Depends(get_session)):
    """The demo file: Idea and Validate approved, Register waiting for a decision."""
    company = Company(**SAMPLE.model_dump(), is_sample=True)
    company.welcome_note = welcome(company)
    company.stages = new_stages(company)
    session.add(company)
    await session.flush()
    templates = kit(company)
    start = now() - timedelta(minutes=50)
    minute = 0
    for stage in company.stages[:3]:
        for line in templates["script"][stage.key]:
            output_id = None
            if line.get("files"):
                t = templates["documents"][line["files"]]
                done = stage.key != "register"
                output = Output(company_id=company.id, kind=t["id"], stage=t["stage"], agent=t["agent"], segment=t["segment"], title=t["title"],
                                content=t["content"], approval="approved" if done else "pending", approved_at=start if done else None,
                                history=[], done_steps=[])
                session.add(output)
                await session.flush()
                output_id = output.id
            session.add(AgentMessage(company_id=company.id, stage=stage.key, agent=line["agent"], kind=line["kind"], text=line["text"],
                                     output_id=output_id, created_at=start + timedelta(minutes=5 * minute)))
            minute += 1
        stage.played = stage.total
    for i, stage in enumerate(company.stages):
        stage.status = "done" if i < 2 else "active" if i == 2 else "locked"
    await session.commit()
    return await company_json(session, company)


@router.get("/{company_id}")
async def read(company_id: int, session: AsyncSession = Depends(get_session)):
    return await company_json(session, await get_company(session, company_id))


@router.patch("/{company_id}")
async def update(company_id: int, body: CompanyPatch, session: AsyncSession = Depends(get_session)):
    company = await get_company(session, company_id)
    for key, value in body.model_dump(exclude_none=True).items():
        setattr(company, key, value.strip() if isinstance(value, str) else value)
    await session.commit()
    return await company_json(session, company)


@router.delete("/{company_id}", status_code=204)
async def delete(company_id: int, session: AsyncSession = Depends(get_session)):
    await session.delete(await get_company(session, company_id))
    await session.commit()


@router.post("/{company_id}/stages/{key}/run")
async def run_stage(company_id: int, key: str, session: AsyncSession = Depends(get_session)):
    company = await get_company(session, company_id)
    stage = next((s for s in company.stages if s.key == key), None)
    if stage is None:
        raise HTTPException(404, "That stage does not exist.")
    if stage.status != "active":
        raise HTTPException(409, "Approve the earlier stage first.")
    if stage.played >= stage.total:
        raise HTTPException(409, "This stage has already finished. Approve its documents to move on.")
    if company.running:
        raise HTTPException(409, "A department is already working. Wait for it to finish.")
    company.running, company.paused = "ceo", False  # shows the queue as busy until the job starts
    await session.commit()
    await runner.submit(Job("stage", company.id, stage=key))
    return await company_json(session, company)


@router.post("/{company_id}/pause")
async def pause(company_id: int, body: Pause, session: AsyncSession = Depends(get_session)):
    company = await get_company(session, company_id)
    company.paused = body.paused
    await session.commit()
    return await company_json(session, company)


@router.get("/{company_id}/boardroom")
async def minutes(company_id: int, session: AsyncSession = Depends(get_session)):
    await get_company(session, company_id)
    rows = await session.scalars(select(AgentMessage).where(AgentMessage.company_id == company_id).order_by(AgentMessage.created_at, AgentMessage.id))
    return [message_json(m) for m in rows]


async def counts_by(s, column, owner, company_id: int) -> tuple:
    """How many rows have each value, e.g. (("approved", 3), ("pending", 1)). Works on SQLite and Postgres alike."""
    rows = (await s.execute(select(column, func.count()).where(owner == company_id).group_by(column))).all()
    return tuple(sorted((str(value), n) for value, n in rows))


# How often the stream looks for changes. Postgres (Supabase) is across the network and its free tier is shared.
CHECK_EVERY_S = 0.4 if settings.DATABASE_URL.startswith("sqlite") else 1.0


async def fingerprint(company_id: int) -> tuple | None:
    """Changes whenever anything the founder can see changes."""
    async with Session() as s:
        company = await s.get(Company, company_id)
        if company is None:
            return None
        # Count and total text length: a reply that replaces its "thinking" line in place still counts as a change.
        msgs = tuple((await s.execute(select(func.count(AgentMessage.id), func.coalesce(func.sum(func.length(AgentMessage.text)), 0))
                                      .where(AgentMessage.company_id == company_id))).one()) + await counts_by(s, AgentMessage.kind, AgentMessage.company_id, company_id)
        notes = tuple((await s.execute(select(func.count(FounderNote.id), func.max(FounderNote.updated_at), func.coalesce(func.sum(func.length(FounderNote.text)), 0))
                                       .where(FounderNote.company_id == company_id, FounderNote.active.is_(True)))).one())
        outs = tuple((await s.execute(select(func.count(Output.id), func.coalesce(func.sum(Output.version), 0))
                                      .where(Output.company_id == company_id))).one()) + await counts_by(s, Output.approval, Output.company_id, company_id)
        call = (await s.execute(select(CallLog.id, CallLog.status, CallLog.intent_status, func.length(CallLog.transcript))
                                .where(CallLog.company_id == company_id).order_by(CallLog.id.desc()).limit(1))).first()
        return (company.running, company.paused, company.welcome_note, tuple((st.status, st.played, st.goal) for st in company.stages), msgs, notes, tuple(outs),
                tuple(call) if call else None)


@router.get("/{company_id}/boardroom/stream")
async def stream(company_id: int, request: Request):
    """Server-sent events: one `change` event whenever the file changes, so the page can refresh."""
    async def events():
        last = None
        while not await request.is_disconnected():
            current = await fingerprint(company_id)
            if current is None:
                yield {"event": "gone", "data": "{}"}
                return
            if current != last:
                last = current
                yield {"event": "change", "data": "{}"}
            await asyncio.sleep(CHECK_EVERY_S)

    return EventSourceResponse(events(), ping=15)


__all__ = ["router", "unlock_next"]
