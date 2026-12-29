"""Starts and finishes calls for both providers (the VoiceCaller of CALL_FEATURE.md section 5).

start_call: re-reads the waiting documents (no call when none is waiting), emails the oldest one if the founder
asked for emails, builds the briefing from the database, writes a call_logs row and rings the page (browser) or
asks Bolna to dial (bolna).
finish_call: reads what the founder asked for. A read-back answered with a clear yes approves the document
(voice approval, undoable for 10 minutes); an unclear request becomes a confirm card; it is all written to
the Boardroom with the founder's own words.
cancel_calls_about: when a document is approved in the app, a call about it that has not been answered is
cancelled and a pending call back about it is dropped."""
import asyncio
import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import Session
from ..models import CallLog, CallSettings, Company, Output
from ..orchestrator.runner import say
from .base import ACTIVE, FALLBACK_TO_BROWSER, mask, now, utc
from .bolna_call import BolnaError, bolna, recording, transcript_text
from .briefing import bolna_variables, briefing, build_facts, pending_outputs
from .intent import extract_intent

log = logging.getLogger(__name__)
_tasks: set[asyncio.Task] = set()

UNANSWERED = {"declined": "The call was declined", "missed": "No answer", "no-answer": "No answer", "busy": "The line was busy",
              "failed": "The call did not go through", "balance-low": "Bolna credits are low", "timeout": "Bolna sent no result within 5 minutes",
              "error": "Bolna reported an error", "canceled": "The call was cancelled", "stopped": "The call was stopped",
              "interrupted": "The server restarted during the call"}
NOT_ANSWERED_YET = {"ringing", "queued", "initiated"}


class NothingWaiting(Exception):
    """No document is waiting for approval, so there is nothing to call about."""


async def active_call(session: AsyncSession, company_id: int) -> CallLog | None:
    return await session.scalar(select(CallLog).where(CallLog.company_id == company_id, CallLog.status.in_(ACTIVE)).order_by(CallLog.id.desc()))


async def get_settings(session: AsyncSession, company_id: int) -> CallSettings:
    row = await session.get(CallSettings, company_id)
    if row is None:
        row = CallSettings(company_id=company_id, provider="bolna" if settings.VOICE_PROVIDER.strip().lower() == "bolna" else "browser")
        session.add(row)
        await session.flush()
    return row


async def start_call(session: AsyncSession, company: Company, provider: str, trigger: str) -> CallLog:
    """Raises NothingWaiting when every document is approved, and BolnaError when Bolna refuses."""
    from ..services.email import email_document

    prefs = await get_settings(session, company.id)
    pending = await pending_outputs(session, company.id)
    if not pending:
        raise NothingWaiting()
    sent = await email_document(session, company, pending[0], "call")
    facts = await build_facts(session, company, emailed=bool(sent and sent.status == "sent"))
    spoken = briefing(facts)
    call = CallLog(company_id=company.id, trigger=trigger, provider=provider, status="ringing", script=spoken.script,
                   phone_masked=mask(prefs.phone_e164) if provider == "bolna" else "", briefed_output_id=pending[0].id,
                   briefing={"facts": facts, "variables": bolna_variables(facts), "source": "database"})
    if provider == "bolna":
        reply = await bolna.place(prefs.phone_e164, call.briefing["variables"])
        call.execution_id, call.status = str(reply["execution_id"]), str(reply.get("status") or "queued")
    session.add(call)
    await session.commit()
    if provider == "bolna":
        _spawn(follow_bolna(call.id))
    log.info("Call %s started for company %s (%s, %s)", call.id, company.id, provider, trigger)
    return call


def _spawn(coro) -> None:
    task = asyncio.create_task(coro)
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


def duration_words(seconds: float | None) -> str:
    if not seconds:
        return "under a minute"
    m, s = divmod(int(round(seconds)), 60)
    return f"{m} min {s} s" if m else f"{s} s"


def _stage(company: Company) -> str:
    return next((s.key for s in company.stages if s.status == "active"), "grow")


async def finish_call(session: AsyncSession, call: CallLog, status: str) -> None:
    """Closes the call, acts on a voice approval, proposes anything unclear, and records it in the Boardroom."""
    from ..services.approval import approve_output

    call.status = status
    call.ended_at = call.ended_at or now()
    if call.duration_s is None and call.answered_at:
        call.duration_s = (utc(call.ended_at) - utc(call.answered_at)).total_seconds()
    company = await session.get(Company, call.company_id)
    pending = await pending_outputs(session, call.company_id)
    titles = {o.id: o.title for o in pending}
    answered = status == "completed" and bool(call.transcript.strip())
    intent = await extract_intent(call.transcript, pending) if answered else None
    call.intent = intent
    n = len(call.briefing.get("facts", {}).get("pending", []))
    about = f"{n} pending approval{'s' if n != 1 else ''}"
    name = company.founder_name
    if not answered:
        call.intent_status = "none"
        say(session, company.id, _stage(company), "ceo", "note", f"Tried to call {name} about {about}. {UNANSWERED.get(status, 'The call ended')}.")
        await session.commit()
        return
    text = f"Called {name} ({duration_words(call.duration_s)}). Briefed on {about}."
    if intent["intent"] == "approve" and intent.get("voice_confirmed"):
        call.intent_status, call.voice_approved_at = "voice_approved", now()
        text += f" Approved by voice on the call: the {titles[intent['output_id']]}. {name} said: “{intent['evidence']}”"
        say(session, company.id, _stage(company), "ceo", "note", text)
        await session.flush()
        await approve_output(session, await session.get(Output, intent["output_id"]))
        await session.commit()
        return
    call.intent_status = "pending_confirm" if intent["intent"] in ("approve", "snooze") else "none"
    if intent["intent"] == "approve":
        text += f" {name} asked to approve the {titles[intent['output_id']]}, but did not clearly confirm, so it waits for their tap in the app."
    elif intent["intent"] == "snooze":
        text += f" {name} asked for a call back in {intent['snooze_minutes']} minutes."
    elif intent["intent"] == "explain" and intent.get("question"):
        text += f" {name} asked: “{intent['question']}”"
    say(session, company.id, _stage(company), "ceo", "note", text)
    await session.commit()


async def cancel_calls_about(session: AsyncSession, output: Output) -> None:
    """The founder approved `output` in the app: drop a call back about it, and cancel a call about it that is
    still ringing or queued. Bolna cannot stop a call already in progress; that call goes on, and every later
    briefing leaves the document out because it is no longer waiting."""
    prefs = await session.get(CallSettings, output.company_id)
    if prefs and prefs.callback_at:
        still_waiting = await pending_outputs(session, output.company_id)
        if prefs.callback_output_id == output.id or not still_waiting:
            prefs.callback_at, prefs.callback_output_id = None, None
    call = await active_call(session, output.company_id)
    if call is None or call.briefed_output_id != output.id or call.status not in NOT_ANSWERED_YET:
        return
    if call.provider == "bolna" and not (call.execution_id and await bolna.stop(call.execution_id)):
        return
    call.status, call.ended_at = "canceled", now()
    company = await session.get(Company, output.company_id)
    say(session, company.id, _stage(company), "ceo", "note", f"Call cancelled: the {output.title} was approved before the call was answered.")


async def follow_bolna(call_id: int) -> None:
    """Background task: follows a Bolna call to its end, saves the result and falls back to the browser if unanswered."""
    async def on_status(data: dict) -> None:
        async with Session() as s:
            call = await s.get(CallLog, call_id)
            if call.status == "canceled":
                return
            call.status = data["status"] if data["status"] != "completed" else call.status
            if data["status"] == "in-progress" and call.answered_at is None:
                call.answered_at = now()
            await s.commit()

    try:
        async with Session() as s:
            execution_id = (await s.get(CallLog, call_id)).execution_id
        data = await bolna.follow(execution_id, on_status)
    except Exception as exc:  # noqa: BLE001  a crashed follower must still close the call
        log.warning("Following Bolna call %s failed: %r", call_id, exc)
        data = {"status": "error"}
    status = data.get("status") or "error"
    async with Session() as s:
        call = await s.get(CallLog, call_id)
        if call.status == "canceled":  # cancelled because the document was approved; already in the Boardroom
            await s.commit()
            return
        call.transcript = transcript_text(data) or call.transcript
        call.duration_s = data.get("conversation_duration") or data.get("conversation_time") or call.duration_s
        cost = data.get("total_cost")
        call.cost = float(cost) if isinstance(cost, (int, float, str)) and str(cost).replace(".", "", 1).isdigit() else call.cost
        call.recording_url = recording(data) or call.recording_url
        if status in UNANSWERED and status != "completed":
            call.error = UNANSWERED[status]
        await finish_call(s, call, status)
        if status in FALLBACK_TO_BROWSER:
            company = await s.get(Company, call.company_id)
            try:
                await start_call(s, company, "browser", "fallback")
            except NothingWaiting:
                pass


async def mark_interrupted() -> None:
    """On startup: calls that were live when the server stopped are closed, so they do not block new ones."""
    async with Session() as s:
        for call in await s.scalars(select(CallLog).where(CallLog.status.in_(ACTIVE))):
            call.status, call.ended_at = "interrupted", now()
        await s.commit()


async def settle() -> None:
    """Tests: waits for Bolna followers still running."""
    while _tasks:
        await asyncio.gather(*list(_tasks), return_exceptions=True)


__all__ = ["start_call", "finish_call", "active_call", "get_settings", "cancel_calls_about", "BolnaError", "NothingWaiting"]
