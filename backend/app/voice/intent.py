"""What the founder asked for on the call.

Input: the transcript and the pending documents. Output: {"intent": approve|explain|snooze|none, "output_id",
"snooze_minutes", "question", "evidence", "voice_confirmed"}. voice_confirmed is set only by fixed rules: the agent
read the title back and the founder's next line was a clear yes. Otherwise NVIDIA (or word rules without a key)
reads the transcript, and the result is only a proposal shown on the confirm card. An output_id that is not
pending is always dropped, and an approve without a valid id becomes "none"."""
import logging
import re
from typing import Any

from pydantic import BaseModel

from ..agents.base import BaseAgent
from ..config import settings
from ..llm.nim_client import LLMError
from ..models import Output

log = logging.getLogger(__name__)
INTENTS = {"approve", "explain", "snooze", "none"}
NONE: dict[str, Any] = {"intent": "none", "output_id": None, "snooze_minutes": None, "question": None, "evidence": None}
FOUNDER = re.compile(r"^\s*(founder|user|human|customer|you)\s*:\s*", re.I)
CEO = re.compile(r"^\s*(ceo|assistant|agent|bot|ai)\s*:\s*", re.I)
READBACK = re.compile(r"you want to approve (?:the )?(?P<title>.+?),?\s*(?:is that )?(?:correct|right)\s*\??\s*$", re.I)
YES = re.compile(r"^\W*(yes|yeah|yep|yup|correct|right|sure|ok|okay|haan|ha|ji|confirm|confirmed|go ahead|do it|approve it|that'?s right|absolutely)\b", re.I)
NO = re.compile(r"\b(no|not|don'?t|wait|later|cancel|stop|hold on)\b", re.I)
SMALL = {"the", "a", "an", "and", "of", "for", "to", "it", "my", "your", "plan", "document", "please"}


class IntentOut(BaseModel):
    intent: str = "none"
    output_id: int | str | None = None
    snooze_minutes: float | None = None
    question: str | None = None
    evidence: str | None = None


class CallIntentAgent(BaseAgent):
    """Call intent extractor (prompt 13). Input: transcript + pending list. Output: IntentOut."""
    name = "ceo"
    prompt = 13
    fast = True
    max_tokens = 600


intent_agent = CallIntentAgent()


def speaker_lines(transcript: str) -> list[tuple[str, str]]:
    """(who, text) for lines with a speaker name; unnamed lines are skipped, so they can never approve anything."""
    out = []
    for ln in transcript.splitlines():
        if FOUNDER.match(ln):
            out.append(("founder", FOUNDER.sub("", ln).strip()))
        elif CEO.match(ln):
            out.append(("ceo", CEO.sub("", ln).strip()))
    return out


def title_match(said: str, pending: list[Output]) -> int | None:
    """The pending document whose title the agent read back (most of its words present)."""
    words = set(re.findall(r"[a-z]+", said.lower())) - SMALL
    best, share = None, 0.0
    for o in pending:
        title = set(re.findall(r"[a-z]+", o.title.lower())) - SMALL
        if title:
            s = len(words & title) / len(title)
            if s > share:
                best, share = o.id, s
    return best if share >= 0.6 else None


def voice_approval(transcript: str, pending: list[Output]) -> dict[str, Any] | None:
    """Approve by voice needs both: the agent read the title back ("You want to approve <title>, correct?")
    and the founder's very next line is a clear yes. The last read-back decides. Returns output_id and evidence."""
    lines = speaker_lines(transcript)
    for i in range(len(lines) - 1, -1, -1):
        who, text = lines[i]
        found = READBACK.search(text) if who == "ceo" else None
        if not found:
            continue
        output_id = title_match(found.group("title"), pending)
        answer = next((t for w, t in lines[i + 1:] if w == "founder"), None)
        if output_id is None or answer is None or not YES.match(answer) or NO.search(answer):
            return None
        asked = next((t for w, t in reversed(lines[:i]) if w == "founder"), "")
        return {"output_id": output_id, "evidence": f"{asked} … {answer}".strip(" …") if asked else answer}
    return None


def founder_lines(transcript: str) -> list[str]:
    lines = [ln for ln in transcript.splitlines() if ln.strip()]
    own = [FOUNDER.sub("", ln).strip() for ln in lines if FOUNDER.match(ln)]
    return own or lines  # a transcript without speaker names: read all of it


def match_output(text: str, pending: list[Output]) -> int | None:
    """The pending document the founder named, or the only one waiting."""
    words = set(re.findall(r"[a-z]+", text.lower())) - SMALL
    best, score = None, 0
    for o in pending:
        overlap = len(words & (set(re.findall(r"[a-z]+", o.title.lower())) - SMALL))
        if overlap > score:
            best, score = o.id, overlap
    if best is None and len(pending) == 1:
        return pending[0].id
    return best if best is not None else (pending[0].id if pending and re.search(r"\b(it|this|that)\b", text.lower()) else None)


def rule_intent(transcript: str, pending: list[Output]) -> dict[str, Any]:
    """The founder's last clear request wins."""
    for line in reversed(founder_lines(transcript)):
        low = line.lower()
        later = re.search(r"\b(call|ring)\b.*\b(in|after)\s+(\d+)\s*(min|minute|minutes|hour|hours|hr|hrs)\b", low)
        if later:
            n = int(later.group(3)) * (60 if later.group(4).startswith(("hour", "hr")) else 1)
            return {**NONE, "intent": "snooze", "snooze_minutes": n, "evidence": line}
        if re.search(r"\b(later|call me back|not now|busy)\b", low):
            return {**NONE, "intent": "snooze", "snooze_minutes": 10, "evidence": line}
        if re.search(r"\bapprove", low) and not re.search(r"\b(don'?t|do not|not|never)\s+approve", low):
            output_id = match_output(low, pending)
            return {**NONE, "intent": "approve", "output_id": output_id, "evidence": line} if output_id else {**NONE, "evidence": line}
        if re.search(r"\b(explain|more|what|why|how|tell me)\b", low):
            return {**NONE, "intent": "explain", "output_id": match_output(low, pending), "question": line, "evidence": line}
    return dict(NONE)


def clean(raw: dict[str, Any], pending: list[Output]) -> dict[str, Any]:
    """Keeps only ids from the pending list (CALL_FEATURE.md: never guess an id)."""
    ids = {o.id for o in pending}
    intent = raw.get("intent") if raw.get("intent") in INTENTS else "none"
    try:
        output_id = int(raw["output_id"]) if raw.get("output_id") not in (None, "", "null") else None
    except (TypeError, ValueError):
        output_id = None
    if output_id not in ids:
        output_id = None
    if intent == "approve" and output_id is None:
        intent = "none"
    minutes = raw.get("snooze_minutes")
    minutes = int(minutes) if isinstance(minutes, (int, float)) and 0 < minutes <= 24 * 60 else (10 if intent == "snooze" else None)
    return {"intent": intent, "output_id": output_id, "snooze_minutes": minutes if intent == "snooze" else None,
            "question": raw.get("question") or None, "evidence": raw.get("evidence") or None, "voice_confirmed": False}


async def extract_intent(transcript: str, pending: list[Output]) -> dict[str, Any]:
    """A read-back answered with a clear yes approves (voice_confirmed). Anything else is only a proposal."""
    if not transcript.strip():
        return {**NONE, "voice_confirmed": False}
    voice = voice_approval(transcript, pending)
    if voice:
        return {**NONE, "intent": "approve", "output_id": voice["output_id"], "evidence": voice["evidence"], "voice_confirmed": True}
    if settings.ai_enabled:
        try:
            listing = "; ".join(f"{o.id}: {o.title}" for o in pending) or "none"
            out = await intent_agent.ask(IntentOut, pending_list=listing, transcript=transcript[-6000:])
            return clean(out.model_dump(), pending)
        except LLMError as exc:
            log.info("Intent extractor fell back to word rules: %s", exc)
    return clean(rule_intent(transcript, pending), pending)
