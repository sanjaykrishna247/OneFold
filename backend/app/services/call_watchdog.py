"""Every 30 seconds: does any founder who opted in have a document waiting too long? Then the CEO calls.

Rules (CALL_FEATURE.md section 5): only companies that opted in and gave a mobile number (files opened before
contact details existed have none, so they are never called); one call at a time; not in quiet hours; not
while paused; at most one call per cooldown window. A "call me in N minutes" callback skips the cooldown
but still respects quiet hours and pause, and is dropped if its document was approved meanwhile. A Bolna call that
cannot be placed falls back to an in-app call. The same pass emails newly filed documents to founders who asked."""
import asyncio
import logging
from datetime import datetime, timedelta

from sqlalchemy import select

from ..config import settings
from ..db import Session
from ..models import CallLog, CallSettings, Company
from ..voice.base import in_quiet_hours, now, utc
from ..voice.briefing import minutes_ago, pending_outputs
from ..voice.caller import BolnaError, NothingWaiting, active_call, start_call
from .email import email_waiting_documents

log = logging.getLogger(__name__)
MISSED_AFTER = timedelta(minutes=2)  # an in-app call nobody answers stops ringing


def should_call(*, oldest_pending_minutes: float | None, last_call_at: datetime | None, at: datetime, quiet_hours: str,
                paused_until: datetime | None, callback_at: datetime | None, call_live: bool) -> str | None:
    """Pure decision, so it is easy to test. Returns the trigger ("watchdog" or "callback") or None."""
    if call_live or oldest_pending_minutes is None:
        return None
    if in_quiet_hours(quiet_hours, at) or (paused_until and utc(paused_until) > at):
        return None
    if callback_at and utc(callback_at) <= at:
        return "callback"
    if oldest_pending_minutes < settings.CALL_AFTER_MINUTES:
        return None
    if last_call_at and at - utc(last_call_at) < timedelta(minutes=settings.CALL_COOLDOWN_MINUTES):
        return None
    return "watchdog"


async def check_once() -> list[int]:
    """One pass over every opted-in company. Returns the ids of calls started (for tests)."""
    started: list[int] = []
    at = now()
    async with Session() as s:
        for call in await s.scalars(select(CallLog).where(CallLog.provider == "browser", CallLog.status == "ringing")):
            if at - utc(call.created_at) > MISSED_AFTER:
                from ..voice.caller import finish_call
                await finish_call(s, call, "missed")
        await email_waiting_documents(s)
        prefs_rows = list(await s.scalars(select(CallSettings).where(CallSettings.opted_in.is_(True), CallSettings.phone_e164 != "")))
        for prefs in prefs_rows:
            company = await s.get(Company, prefs.company_id)
            if company is None:
                continue
            pending = await pending_outputs(s, company.id)
            if prefs.callback_at and prefs.callback_output_id and all(o.id != prefs.callback_output_id for o in pending):
                prefs.callback_at, prefs.callback_output_id = None, None  # its document was approved: no call back
                await s.commit()
            last = await s.scalar(select(CallLog.created_at).where(CallLog.company_id == company.id).order_by(CallLog.id.desc()).limit(1))
            trigger = should_call(oldest_pending_minutes=max((minutes_ago(o) for o in pending), default=None), last_call_at=last, at=at,
                                  quiet_hours=prefs.quiet_hours or settings.CALL_QUIET_HOURS, paused_until=prefs.paused_until,
                                  callback_at=prefs.callback_at, call_live=await active_call(s, company.id) is not None)
            if not trigger:
                continue
            if trigger == "callback":
                prefs.callback_at, prefs.callback_output_id = None, None
            provider = "bolna" if prefs.provider == "bolna" and prefs.phone_e164 and settings.bolna_ready else "browser"
            try:
                call = await start_call(s, company, provider, trigger)
            except NothingWaiting:
                continue
            except BolnaError as exc:
                log.info("Bolna call failed, ringing the app instead: %s", exc)
                call = await start_call(s, company, "browser", "fallback")
                call.error = str(exc)
                await s.commit()
            started.append(call.id)
    return started


async def watch() -> None:
    while True:
        try:
            await check_once()
        except Exception as exc:  # noqa: BLE001  the watchdog must keep running
            log.warning("Call watchdog pass failed: %r", exc)
        await asyncio.sleep(settings.CALL_WATCH_INTERVAL_S)


class Watchdog:
    def __init__(self) -> None:
        self.task: asyncio.Task | None = None

    def start(self) -> None:
        if self.task is None or self.task.done():
            self.task = asyncio.create_task(watch())

    async def stop(self) -> None:
        if self.task:
            self.task.cancel()
            try:
                await self.task
            except asyncio.CancelledError:
                pass
            self.task = None


watchdog = Watchdog()
