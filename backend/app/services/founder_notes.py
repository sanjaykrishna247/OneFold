"""Founder notes: things the team should remember, typed in the Boardroom with "Add note".

Saving a note runs simple rules first and asks the LLM only when a rule is unsure:
1. Secrets (passwords, OTPs, card or bank numbers, Aadhaar, PAN) are blocked outright.
2. A note that reads like a question asks "Send as a message instead?" first.
3. At most 20 active notes.
4. An exact or near-duplicate note asks "Save anyway?" first.
5. A note that contradicts an older one (same subject, different number) replaces it.
6. The tag comes from keywords; one LLM call only when no keyword fits (null is fine).
No agent replies to a note. Notes shape future work and new versions, never approved documents."""
import re
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..agents.base import BaseAgent
from ..config import settings
from ..llm.nim_client import LLMError
from ..models import FounderNote, now

NOTE_LIMIT = 300
MAX_NOTES = 20
TAGS = ("fact", "constraint", "preference", "decision")

SECRET_ERROR = "Don't save passwords or ID numbers here."
LIMIT_ERROR = f"You have {MAX_NOTES} notes. Delete or merge one first."
QUESTION_PROMPT = "This looks like a question. Send as a message instead?"
DUPLICATE_PROMPT = "You already have a note like this"
SAVED = "Saved. Your team will use this from now on."

SECRET_PATTERNS = [
    re.compile(r"\b(password|passcode|passwd|pwd|upi pin|atm pin|mpin|cvv)\b\s*(is|:|=|-)?\s*\S{3,}", re.I),
    re.compile(r"\botp\b\D{0,12}\d{4,8}\b", re.I),
    re.compile(r"\b\d{4}[ -]?\d{4}[ -]?\d{4}\b(?![ -]?\d)"),  # Aadhaar: 12 digits, often in fours
    re.compile(r"\b(?:\d[ -]?){13,19}\b"),  # card numbers
    re.compile(r"\b(account|a/c|acct)\s*(no\.?|number|#)?\s*[:\-]?\s*\d{9,18}\b", re.I),
    re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b", re.I),  # PAN
    re.compile(r"\b(aadhaar|aadhar|pan card|pan number|password)\b.*\d", re.I),
]

QUESTION_START = re.compile(r"^\s*(ask|what|how|why|can|could|should|do|does|when|where|which|who)\b", re.I)

TAG_WORDS: list[tuple[str, re.Pattern[str]]] = [
    ("decision", re.compile(r"\b(decided|we will|we'll|going with|go with|chose|chosen|final(ly)?|settled on|let's)\b", re.I)),
    ("constraint", re.compile(r"\b(budget|deadline|only|must|cannot|can't|not allowed|limit|at most|max(imum)?|no more than|"
                              r"by (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*|before|within|lakh|crore|₹|rs\.?|inr)\b|₹", re.I)),
    ("preference", re.compile(r"\b(prefer|prefers|i like|we like|i'd like|we'd like|i want|we want|love|hate|dislike|rather|avoid|tone|style|friendly|formal)\b", re.I)),
    ("fact", re.compile(r"\b(we have|we are|our|is|are|has|have|based in|located|team of|already)\b", re.I)),
]

# Subjects a note can be about. Two notes about the same subject with different numbers contradict each other.
KEY_TERMS: dict[str, re.Pattern[str]] = {
    "budget": re.compile(r"\b(budget|spend|capital|money to start)\b", re.I),
    "price": re.compile(r"\b(price|pricing|mrp|charge|cost per)\b", re.I),
    "launch": re.compile(r"\b(launch|go live|open(ing)? date)\b", re.I),
    "team": re.compile(r"\b(team|co-?founders?|employees|staff|people)\b", re.I),
    "city": re.compile(r"\b(city|based in|located in|location)\b", re.I),
    "funding": re.compile(r"\b(funding|raise|raising|investment|loan)\b", re.I),
    "customer": re.compile(r"\b(target customers?|audience|customers? are|selling to)\b", re.I),
    "deadline": re.compile(r"\b(deadline|due)\b", re.I),
    "name": re.compile(r"\b(brand name|company name|called)\b", re.I),
}

NUMBER = re.compile(r"\d+(?:[.,]\d+)*\s*(?:lakh|lakhs|crore|k|%)?", re.I)


def has_secret(text: str) -> bool:
    return any(p.search(text) for p in SECRET_PATTERNS)


def looks_like_question(text: str) -> bool:
    stripped = text.strip()
    return stripped.endswith("?") or bool(QUESTION_START.match(stripped))


def words(text: str) -> set[str]:
    return set(re.findall(r"[\w₹]+", text.lower()))


def numbers(text: str) -> set[str]:
    return {re.sub(r"[\s,]", "", n.group(0).lower()) for n in NUMBER.finditer(text)}


def is_duplicate(new: str, old: str) -> bool:
    """Same text, or 80% of the words shared with the same numbers."""
    a, b = words(new), words(old)
    if not a or not b:
        return False
    if " ".join(sorted(a)) == " ".join(sorted(b)):
        return True
    return numbers(new) == numbers(old) and len(a & b) / len(a | b) >= 0.8


def keyword_tag(text: str) -> str | None:
    return next((tag for tag, rx in TAG_WORDS if rx.search(text)), None)


def key_term(text: str) -> str | None:
    return next((term for term, rx in KEY_TERMS.items() if rx.search(text)), None)


def sure_contradiction(new: str, old: str) -> bool | None:
    """True: same subject, both carry numbers and they differ. False: different subjects.
    None: same subject but no numbers to compare, so a rule cannot tell."""
    term = key_term(new)
    if term is None or term != key_term(old):
        return False
    a, b = numbers(new), numbers(old)
    if a and b:
        return a != b
    return None


class NoteCheck(BaseModel):
    tag: Literal["fact", "constraint", "preference", "decision"] | None = None
    contradicts: int | str | None = None


class NoteCheckAgent(BaseAgent):
    """Prompt 16. Input: the new note and earlier notes. Output: a tag and the id of a contradicted note."""
    name = "note_check"
    prompt = 16
    fast = True
    max_tokens = 300


async def llm_check(text: str, earlier: list[FounderNote]) -> NoteCheck:
    """One small LLM call, used only when the rules are unsure. Any failure means "no tag, no contradiction"."""
    if not settings.ai_enabled:
        return NoteCheck()
    listing = "\n".join(f"{n.id}: {n.text}" for n in earlier) or "(none)"
    try:
        return await NoteCheckAgent().ask(NoteCheck, user=f"New note: {text}\nReply with the JSON object now.", earlier=listing)
    except LLMError:
        return NoteCheck()


@dataclass
class SaveResult:
    """What the page shows after "Save note". status: saved, confirm (question or duplicate) or blocked."""
    status: Literal["saved", "confirm", "blocked"]
    message: str
    reason: str | None = None  # question, duplicate, secret, limit
    note: FounderNote | None = None
    replaced: FounderNote | None = None
    similar: FounderNote | None = None


async def active_notes(session: AsyncSession, company_id: int) -> list[FounderNote]:
    rows = await session.scalars(select(FounderNote).where(FounderNote.company_id == company_id, FounderNote.active.is_(True))
                                 .order_by(FounderNote.created_at.desc(), FounderNote.id.desc()))
    return list(rows.all())


def clean_text(raw: str, limit: int) -> str:
    """Trims the ends and drops control characters other than new lines. Raises ValueError with the founder's message."""
    text = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", "", raw or "").strip()
    if not text:
        raise ValueError("Write something first.")
    if len(text) > limit:
        raise ValueError(f"Keep it under {limit} characters.")
    return text


async def find_replaced(text: str, tag: str | None, notes: list[FounderNote]) -> FounderNote | None:
    """The older note this one contradicts: the rules first, then one LLM call for same-subject notes they cannot judge."""
    unsure: list[FounderNote] = []
    for old in notes:
        if tag and old.tag and old.tag != tag:
            continue
        verdict = sure_contradiction(text, old.text)
        if verdict:
            return old
        if verdict is None:
            unsure.append(old)
    if not unsure:
        return None
    check = await llm_check(text, unsure)
    return next((n for n in unsure if str(n.id) == str(check.contradicts)), None)


async def save_note(session: AsyncSession, company_id: int, raw: str, force: bool = False) -> SaveResult:
    """Runs the rules in the module docstring and saves the note. Does not commit."""
    text = clean_text(raw, NOTE_LIMIT)
    if has_secret(text):
        return SaveResult("blocked", SECRET_ERROR, "secret")
    if not force and looks_like_question(text):
        return SaveResult("confirm", QUESTION_PROMPT, "question")
    notes = await active_notes(session, company_id)
    similar = next((n for n in notes if is_duplicate(text, n.text)), None)
    if similar and not force:
        return SaveResult("confirm", DUPLICATE_PROMPT, "duplicate", similar=similar)
    tag = keyword_tag(text)
    if tag is None:
        tag = (await llm_check(text, [])).tag
    replaced = None if similar else await find_replaced(text, tag, notes)
    if len(notes) - (1 if replaced else 0) >= MAX_NOTES:
        return SaveResult("blocked", LIMIT_ERROR, "limit")
    note = FounderNote(company_id=company_id, text=text, tag=tag, active=True)
    session.add(note)
    await session.flush()
    if replaced:
        replaced.active, replaced.replaced_by, replaced.updated_at = False, note.id, now()
    return SaveResult("saved", SAVED, note=note, replaced=replaced)


def note_json(n: FounderNote) -> dict:
    return {"id": n.id, "text": n.text, "tag": n.tag, "active": n.active, "replaced_by": n.replaced_by,
            "created_at": n.created_at.isoformat() if n.created_at else None, "updated_at": n.updated_at.isoformat() if n.updated_at else None}
