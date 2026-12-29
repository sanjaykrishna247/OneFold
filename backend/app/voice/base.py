"""Shared pieces of a call: statuses, the phone mask, time helpers and the call's JSON for the frontend."""
import re
from datetime import datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from ..config import settings
from ..models import CallLog

# Bolna's own statuses are kept as they are, so the log matches Bolna's dashboard.
ACTIVE = {"ringing", "live", "queued", "initiated", "in-progress", "call-disconnected"}
BOLNA_FINAL = {"completed", "no-answer", "busy", "failed", "canceled", "stopped", "error", "balance-low"}
FALLBACK_TO_BROWSER = {"no-answer", "busy", "failed", "balance-low"}
PHONE = re.compile(r"^\+[1-9]\d{7,14}$")


def utc(dt: datetime | None) -> datetime | None:
    """SQLite hands back naive datetimes; every time in the app is UTC."""
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def now() -> datetime:
    return datetime.now(timezone.utc)


def mask(phone: str) -> str:
    """+919876543210 -> +91 98xxx xx210. The full number never leaves call_settings."""
    if not phone:
        return ""
    digits = phone[1:]
    cc = "91" if digits.startswith("91") and len(digits) == 12 else digits[: max(1, len(digits) - 10)]
    rest = digits[len(cc):]
    if len(rest) < 5:
        return f"+{cc} xxxxx"
    hidden = rest[:2] + "x" * (len(rest) - 5) + rest[-3:]
    return f"+{cc} {hidden[:5]} {hidden[5:]}"


def normalise_phone(raw: str) -> str:
    """Indian numbers become +91 E.164: "98765 43210", "09876543210" and "919876543210" all give +919876543210.
    A number that already starts with + is kept as typed (digits only)."""
    text = raw.strip()
    digits = re.sub(r"\D", "", text)
    if not digits:
        return ""
    if text.startswith("+"):
        return f"+{digits}"
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10 and digits[0] in "6789":
        return f"+91{digits}"
    if len(digits) == 12 and digits.startswith("91"):
        return f"+{digits}"
    return f"+{digits}"


INDIAN_MOBILE = re.compile(r"^\+91[6-9]\d{9}$")
MOBILE_ERROR = "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9, like 98765 43210."


def indian_mobile(raw: str) -> str:
    """"" stays "" (no number). Anything else must be a 10-digit Indian mobile; it is saved as +91XXXXXXXXXX."""
    if not raw or not raw.strip() or raw.strip() == "+91":
        return ""
    phone = normalise_phone(raw)
    if not INDIAN_MOBILE.match(phone):
        raise ValueError(MOBILE_ERROR)
    return phone


def scrub(text: str) -> str:
    """Masks anything that looks like a phone number before a message is logged or shown."""
    return re.sub(r"\+?\d[\d\s-]{7,}\d", lambda m: mask("+" + re.sub(r"\D", "", m.group())), text)


def _parse(hhmm: str) -> time:
    h, m = hhmm.strip().split(":")
    return time(int(h), int(m))


def in_quiet_hours(window: str, at: datetime) -> bool:
    """`window` like "21:30-08:00" on the founder's clock. A window may cross midnight."""
    if not window or "-" not in window:
        return False
    try:
        start, end = (_parse(p) for p in window.split("-", 1))
    except ValueError:
        return False
    local = at.astimezone(ZoneInfo(settings.CALL_TIMEZONE)).time()
    return start <= local < end if start < end else local >= start or local < end


def next_midnight(at: datetime) -> datetime:
    local = at.astimezone(ZoneInfo(settings.CALL_TIMEZONE))
    midnight = datetime.combine(local.date() + timedelta(days=1), time(0), tzinfo=local.tzinfo)
    return midnight.astimezone(timezone.utc)


def iso(dt: datetime | None) -> str | None:
    dt = utc(dt)
    return dt.isoformat() if dt else None


def call_json(log: CallLog) -> dict[str, Any]:
    return {
        "id": log.id, "trigger": log.trigger, "provider": log.provider, "status": log.status, "active": log.status in ACTIVE,
        "phone_masked": log.phone_masked, "briefing": log.briefing, "script": log.script, "transcript": log.transcript,
        "duration_s": log.duration_s, "cost": log.cost, "recording_url": log.recording_url, "error": log.error,
        "intent": log.intent, "intent_status": log.intent_status, "briefed_output_id": log.briefed_output_id,
        "voice_approved_at": iso(log.voice_approved_at),
        "created_at": iso(log.created_at), "answered_at": iso(log.answered_at), "ended_at": iso(log.ended_at),
    }
