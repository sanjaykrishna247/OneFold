"""Calls: settings, Simulate call, the in-app call, and confirming what the founder asked for on a call."""
import re
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import get_session
from ..models import CallLog, Company, Output
from ..voice import browser_call
from ..voice.base import ACTIVE, call_json, indian_mobile, iso, mask, next_midnight, now, utc
from ..voice.briefing import pending_outputs
from ..services.approval import approve_output
from ..services.email import email_json
from ..models import EmailLog
from ..voice.caller import BolnaError, NothingWaiting, active_call, finish_call, get_settings, start_call
from ..orchestrator.runner import say

router = APIRouter(tags=["calls"])


class SettingsIn(BaseModel):
    phone_e164: str | None = Field(default=None, max_length=20)  # None keeps the saved number; "" removes it
    opted_in: bool | None = None
    provider: Literal["browser", "bolna"] | None = None
    quiet_hours: str | None = Field(default=None, max_length=20)
    email_opt_in: bool | None = None


class SimulateIn(BaseModel):
    provider: Literal["browser", "bolna"] | None = None


class ReplyIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class EndIn(BaseModel):
    declined: bool = False


class PauseIn(BaseModel):
    minutes: int | None = Field(default=None, ge=1, le=7 * 24 * 60)  # None = "Don't call today" (until midnight)


async def company_or_404(session: AsyncSession, company_id: int) -> Company:
    company = await session.get(Company, company_id)
    if company is None:
        raise HTTPException(404, "This company file does not exist. Open a new one.")
    return company


async def call_or_404(session: AsyncSession, call_id: int) -> CallLog:
    call = await session.get(CallLog, call_id)
    if call is None:
        raise HTTPException(404, "This call is no longer in the log.")
    return call


def bolna_problem(prefs) -> str | None:
    """Why a real phone call cannot be placed right now, in words the founder can act on."""
    if not prefs.phone_e164:
        return "Add your phone number in Call settings first."
    if not prefs.opted_in:
        return "Turn on “Call me when approvals wait” in Call settings first."
    if not settings.BOLNA_API_KEY.strip():
        return "Add BOLNA_API_KEY to .env, then restart the server."
    if not settings.BOLNA_AGENT_ID.strip():
        return "Add BOLNA_AGENT_ID to .env (copy it from your agent in Bolna's dashboard), then restart the server."
    return None


def mask_email(email: str | None) -> str:
    if not email or "@" not in email:
        return ""
    name, domain = email.split("@", 1)
    return f"{name[:1]}{'•' * max(2, len(name) - 1)}@{domain}"


async def settings_json(session: AsyncSession, company_id: int) -> dict:
    prefs = await get_settings(session, company_id)
    company = await session.get(Company, company_id)
    last_cost = await session.scalar(select(CallLog.cost).where(CallLog.company_id == company_id, CallLog.cost.is_not(None)).order_by(CallLog.id.desc()).limit(1))
    return {"phone_set": bool(prefs.phone_e164), "phone_masked": mask(prefs.phone_e164), "opted_in": prefs.opted_in, "provider": prefs.provider,
            "quiet_hours": prefs.quiet_hours or settings.CALL_QUIET_HOURS, "paused_until": iso(prefs.paused_until) if prefs.paused_until and utc(prefs.paused_until) > now() else None,
            "callback_at": iso(prefs.callback_at), "bolna_problem": bolna_problem(prefs), "call_after_minutes": settings.CALL_AFTER_MINUTES,
            "cooldown_minutes": settings.CALL_COOLDOWN_MINUTES, "last_cost": last_cost,
            "email_set": bool(company.email), "email_masked": mask_email(company.email), "email_opt_in": prefs.email_opt_in,
            "email_ready": bool(settings.RESEND_API_KEY.strip())}


@router.get("/api/companies/{company_id}/call-settings")
async def read_settings(company_id: int, session: AsyncSession = Depends(get_session)):
    await company_or_404(session, company_id)
    body = await settings_json(session, company_id)
    await session.commit()
    return body


@router.put("/api/companies/{company_id}/call-settings")
async def save_settings(company_id: int, body: SettingsIn, session: AsyncSession = Depends(get_session)):
    await company_or_404(session, company_id)
    prefs = await get_settings(session, company_id)
    if body.phone_e164 is not None:
        try:
            prefs.phone_e164 = indian_mobile(body.phone_e164)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
    if body.email_opt_in is not None:
        company = await session.get(Company, company_id)
        if body.email_opt_in and not company.email:
            raise HTTPException(422, "This file has no email address. Emails need the address given when the file was opened.")
        prefs.email_opt_in = body.email_opt_in
    if body.quiet_hours is not None:
        q = body.quiet_hours.strip()
        if q and not re.match(r"^\d{1,2}:\d{2}-\d{1,2}:\d{2}$", q):
            raise HTTPException(422, "Write quiet hours like 21:30-08:00.")
        prefs.quiet_hours = q
    if body.opted_in is not None:
        if body.opted_in and not prefs.phone_e164:
            raise HTTPException(422, "Add your mobile number first, so the CEO knows where to call.")
        prefs.opted_in = body.opted_in
    if body.provider is not None:
        prefs.provider = body.provider
    prefs.updated_at = now()
    await session.commit()
    return await settings_json(session, company_id)


@router.post("/api/companies/{company_id}/calls/simulate")
async def simulate(company_id: int, body: SimulateIn, session: AsyncSession = Depends(get_session)):
    """The Simulate call button: the same pipeline as the watchdog, without the wait, cooldown or quiet hours."""
    company = await company_or_404(session, company_id)
    prefs = await get_settings(session, company_id)
    provider = body.provider or prefs.provider
    if await active_call(session, company_id):
        raise HTTPException(409, "A call is already on. End it before starting another.")
    if provider == "bolna" and (problem := bolna_problem(prefs)):
        raise HTTPException(422, problem)
    try:
        call = await start_call(session, company, provider, "simulate")
    except NothingWaiting as exc:
        raise HTTPException(409, "Nothing is waiting for your approval, so there is nothing to call about.") from exc
    except BolnaError as exc:
        raise HTTPException(502, str(exc)) from exc
    return call_json(call)


@router.get("/api/companies/{company_id}/calls")
async def list_calls(company_id: int, session: AsyncSession = Depends(get_session)):
    await company_or_404(session, company_id)
    rows = await session.scalars(select(CallLog).where(CallLog.company_id == company_id).order_by(CallLog.id.desc()).limit(30))
    return [call_json(c) for c in rows]


@router.get("/api/companies/{company_id}/calls/active")
async def current_call(company_id: int, session: AsyncSession = Depends(get_session)):
    call = await active_call(session, company_id)
    return call_json(call) if call else None


@router.get("/api/calls/{call_id}")
async def read_call(call_id: int, session: AsyncSession = Depends(get_session)):
    return call_json(await call_or_404(session, call_id))


@router.post("/api/calls/{call_id}/answer")
async def answer(call_id: int, session: AsyncSession = Depends(get_session)):
    """In-app call: the founder pressed Answer. The script becomes the CEO's first line."""
    call = await call_or_404(session, call_id)
    if call.provider != "browser" or call.status != "ringing":
        raise HTTPException(409, "This call is not ringing any more.")
    call.status, call.answered_at = "live", now()
    browser_call.add_line(call, "CEO", call.script)
    await session.commit()
    return call_json(call)


@router.post("/api/calls/{call_id}/browser-reply")
async def browser_reply(call_id: int, body: ReplyIn, session: AsyncSession = Depends(get_session)):
    call = await call_or_404(session, call_id)
    if call.provider != "browser" or call.status != "live":
        raise HTTPException(409, "This call has ended.")
    result = browser_call.answer(call, body.text, await pending_outputs(session, call.company_id))
    await session.commit()
    if result["end"]:
        await finish_call(session, call, "completed")
    return {**result, "call": call_json(call)}


@router.post("/api/calls/{call_id}/end")
async def end(call_id: int, body: EndIn | None = None, session: AsyncSession = Depends(get_session)):
    call = await call_or_404(session, call_id)
    if call.status not in ACTIVE:
        return call_json(call)
    if call.provider == "bolna":
        raise HTTPException(409, "Hang up on your phone; the app updates when Bolna reports the end.")
    await finish_call(session, call, "declined" if call.status == "ringing" or (body and body.declined) else "completed")
    return call_json(call)


@router.post("/api/calls/{call_id}/intent/confirm")
async def confirm(call_id: int, session: AsyncSession = Depends(get_session)):
    """The one tap that turns a request made on the call into an action."""
    call = await call_or_404(session, call_id)
    if call.intent_status != "pending_confirm" or not call.intent:
        raise HTTPException(409, "There is nothing from this call to confirm.")
    intent = call.intent
    result: dict = {}
    if intent["intent"] == "approve":
        output = await session.get(Output, intent["output_id"])
        if output is None:
            raise HTTPException(404, "That document is no longer in the file.")
        await approve_output(session, output)
        await session.commit()
        from ..services.files import output_json
        result["output"] = output_json(output)
    elif intent["intent"] == "snooze":
        prefs = await get_settings(session, call.company_id)
        prefs.callback_at = now() + timedelta(minutes=intent["snooze_minutes"] or 10)
        prefs.callback_output_id = call.briefed_output_id
    call = await call_or_404(session, call_id)
    call.intent_status = "confirmed"
    await session.commit()
    return {**result, "call": call_json(call)}


UNDO_MINUTES = 10


@router.post("/api/calls/{call_id}/undo")
async def undo_voice_approval(call_id: int, session: AsyncSession = Depends(get_session)):
    """Undo for a voice approval, for 10 minutes after it: the document goes back to waiting."""
    call = await call_or_404(session, call_id)
    if call.intent_status != "voice_approved" or not call.intent:
        raise HTTPException(409, "There is no voice approval on this call to undo.")
    if now() - utc(call.voice_approved_at) > timedelta(minutes=UNDO_MINUTES):
        raise HTTPException(409, "Undo was open for 10 minutes and has closed. Open the document to change it.")
    output = await session.get(Output, call.intent["output_id"])
    if output is None:
        raise HTTPException(404, "That document is no longer in the file.")
    output.approval, output.approved_at = "pending", None
    if output.replaces_id and (old := await session.get(Output, output.replaces_id)) is not None:
        old.superseded = False  # the earlier approved version stands again until this one is decided
    call.intent_status = "undone"
    company = await session.get(Company, call.company_id)
    stage = next((s.key for s in company.stages if s.status == "active"), output.stage)
    say(session, company.id, stage, "founder", "note", f"Undid the voice approval of the {output.title}. It is waiting again.", output.id)
    await session.commit()
    return call_json(call)


@router.get("/api/companies/{company_id}/emails")
async def list_emails(company_id: int, session: AsyncSession = Depends(get_session)):
    await company_or_404(session, company_id)
    rows = await session.scalars(select(EmailLog).where(EmailLog.company_id == company_id).order_by(EmailLog.id.desc()).limit(30))
    return [email_json(r) for r in rows]


@router.post("/api/calls/{call_id}/intent/dismiss")
async def dismiss(call_id: int, session: AsyncSession = Depends(get_session)):
    call = await call_or_404(session, call_id)
    if call.intent_status == "pending_confirm":
        call.intent_status = "dismissed"
        await session.commit()
    return call_json(call)


@router.post("/api/companies/{company_id}/calls/pause")
async def pause_calls(company_id: int, body: PauseIn, session: AsyncSession = Depends(get_session)):
    await company_or_404(session, company_id)
    prefs = await get_settings(session, company_id)
    prefs.paused_until = now() + timedelta(minutes=body.minutes) if body.minutes else next_midnight(now())
    await session.commit()
    return await settings_json(session, company_id)


@router.delete("/api/companies/{company_id}/calls/pause")
async def resume_calls(company_id: int, session: AsyncSession = Depends(get_session)):
    await company_or_404(session, company_id)
    prefs = await get_settings(session, company_id)
    prefs.paused_until = None
    await session.commit()
    return await settings_json(session, company_id)
