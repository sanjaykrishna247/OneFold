"""The free in-app call. The page rings, the browser speaks the script, and the founder replies by voice or
buttons. Replies during the call use fixed rules and the documents' own text (no new facts); the full
transcript is read again by the intent extractor when the call ends."""
import re
from typing import Any

from ..models import CallLog, Output
from .intent import NO, READBACK, YES, rule_intent, speaker_lines, title_match

ENDING = re.compile(r"\b(bye|end( the)? call|hang up|that'?s all|nothing else|thank(s| you))\b", re.I)


def add_line(log: CallLog, who: str, text: str) -> None:
    log.transcript = f"{log.transcript}\n{who}: {text}".strip()


def first_sentences(text: str, n: int = 2) -> str:
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    return " ".join(parts[:n])


def reply_to(text: str, pending: list[Output], transcript: str = "") -> tuple[str, bool]:
    """The CEO's answer to one thing the founder said, and whether the call should end after it.
    An approval is always read back first; the answer to the read-back decides."""
    by_id = {o.id: o for o in pending}
    last_ceo = next((t for w, t in reversed(speaker_lines(transcript)) if w == "ceo"), "")
    readback = READBACK.search(last_ceo)
    if readback:
        output_id = title_match(readback.group("title"), pending)
        if output_id and YES.match(text) and not NO.search(text):
            return f"Done. The {by_id[output_id].title} will be approved in the app when we hang up. Anything else?", False
        if NO.search(text):
            return "Okay, I will not approve it. Anything else?", False
    intent = rule_intent(f"Founder: {text}", pending)
    kind = intent["intent"]
    if kind == "snooze":
        return f"Okay, I will call you back in {intent['snooze_minutes']} minutes. Thanks, talk soon.", True
    if kind == "approve" and intent["output_id"] in by_id:
        return f"You want to approve the {by_id[intent['output_id']].title}, correct?", False
    if re.search(r"\bapprove", text, re.I) and len(pending) > 1:
        return f"Which one? Waiting are: {', '.join(o.title for o in pending[:3])}.", False
    if kind == "explain":
        doc = by_id.get(intent["output_id"]) or (pending[0] if pending else None)
        if doc is None:
            return "Nothing is waiting right now. The details are in the app under Documents.", False
        why = first_sentences(str(doc.content.get("why", "")))
        step = (doc.content.get("how") or [""])[0]
        tail = f" The first step: {step}" if step else ""
        return f"The {doc.title}. {why}{tail} Do you want to approve it?", False
    if ENDING.search(text):
        return "Thanks, talk soon.", True
    return "I can approve the document for you, explain it, or call you later. The rest is in the app under Approvals.", False


def answer(log: CallLog, text: str, pending: list[Output]) -> dict[str, Any]:
    earlier = log.transcript
    add_line(log, "Founder", text.strip())
    reply, end = reply_to(text, pending, earlier)
    add_line(log, "CEO", reply)
    return {"reply": reply, "end": end}
