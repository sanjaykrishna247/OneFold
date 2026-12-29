"""Boardroom messages and founder notes (docs/boardroom.md).

Every route checks that the message or note belongs to the company the page has open: note and message
routes take ?company_id= and answer 404 when it does not match, so nothing lands in the wrong file."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_session
from ..models import AgentMessage, Company, FounderNote, now
from ..orchestrator.messages import MESSAGE_LIMIT, active_stage, post_message, say
from ..orchestrator.runner import Job, runner
from ..services import founder_notes as fn
from ..services.files import message_json
from .companies import get_company

router = APIRouter(tags=["boardroom"])


class MessageIn(BaseModel):
    text: str = Field(max_length=8000)
    mentions: list[str] = Field(default_factory=list, max_length=8)
    idempotency_key: str | None = Field(default=None, max_length=64)


class NoteIn(BaseModel):
    text: str = Field(max_length=8000)
    force: bool = False


class NotePatch(BaseModel):
    text: str | None = Field(default=None, max_length=8000)
    tag: Literal["fact", "constraint", "preference", "decision"] | None = None
    active: bool | None = None


class Force(BaseModel):
    force: bool = False


def cleaned(text: str, limit: int) -> str:
    try:
        return fn.clean_text(text, limit)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


async def owned_message(session: AsyncSession, message_id: int, company_id: int) -> AgentMessage:
    row = await session.get(AgentMessage, message_id)
    if row is None or row.company_id != company_id:
        raise HTTPException(404, "This message is not in the company file you have open.")
    return row


async def owned_note(session: AsyncSession, note_id: int, company_id: int) -> FounderNote:
    row = await session.get(FounderNote, note_id)
    if row is None or row.company_id != company_id:
        raise HTTPException(404, "This note is not in the company file you have open.")
    return row


async def notes_json(session: AsyncSession, company_id: int) -> dict:
    notes = await fn.active_notes(session, company_id)
    return {"notes": [fn.note_json(n) for n in notes], "count": len(notes), "limit": fn.MAX_NOTES}


# ---- Messages ----

@router.post("/api/companies/{company_id}/messages")
async def send_message(company_id: int, body: MessageIn, session: AsyncSession = Depends(get_session)):
    company = await get_company(session, company_id)
    text = cleaned(body.text, MESSAGE_LIMIT)
    busy = bool(company.running) or runner.busy_for(company.id)
    message, line, duplicate = await post_message(session, company, text, body.mentions, body.idempotency_key, busy)
    await session.commit()
    if line.kind == "thinking" and not duplicate:
        await runner.submit(Job("message", company.id, message_id=line.id))
    return {"message": message_json(message), "line": message_json(line), "duplicate": duplicate}


@router.get("/api/companies/{company_id}/messages")
async def list_messages(company_id: int, before: int | None = None, limit: int = 100, session: AsyncSession = Depends(get_session)):
    await get_company(session, company_id)
    query = select(AgentMessage).where(AgentMessage.company_id == company_id)
    if before:
        query = query.where(AgentMessage.id < before)
    rows = list((await session.scalars(query.order_by(AgentMessage.id.desc()).limit(max(1, min(limit, 300))))).all())
    return [message_json(m) for m in reversed(rows)]


@router.post("/api/messages/{message_id}/retry")
async def retry(message_id: int, company_id: int, session: AsyncSession = Depends(get_session)):
    line = await owned_message(session, message_id, company_id)
    if line.kind != "failed":
        raise HTTPException(409, "This reply is not waiting for a retry.")
    busy = runner.busy_for(company_id) or bool((await session.get(Company, company_id)).running)
    line.kind = "thinking"
    line.text = "Trying again after the current task." if busy else "Trying again…"
    line.meta = {**(line.meta or {}), "state": "queued" if busy else "thinking", "retry": False}
    await session.commit()
    await runner.submit(Job("message", company_id, message_id=line.id))
    return message_json(line)


@router.post("/api/messages/{message_id}/save-as-note")
async def save_as_note(message_id: int, company_id: int, body: Force | None = None, session: AsyncSession = Depends(get_session)):
    message = await owned_message(session, message_id, company_id)
    if message.agent != "founder" or message.kind != "message":
        raise HTTPException(409, "Only your own messages can be saved as notes.")
    result = await store_note(session, await get_company(session, company_id), message.text, bool(body and body.force))
    if result["status"] == "saved":
        message.meta = {**(message.meta or {}), "offer_note": False, "saved_note_id": result["note"]["id"]}
        await session.commit()
    return result


# ---- Notes ----

@router.get("/api/companies/{company_id}/notes")
async def list_notes(company_id: int, session: AsyncSession = Depends(get_session)):
    await get_company(session, company_id)
    return await notes_json(session, company_id)


async def store_note(session: AsyncSession, company: Company, text: str, force: bool) -> dict:
    """Saves a note with the rules in services/founder_notes.py and records it in the minutes."""
    try:
        result = await fn.save_note(session, company.id, text, force)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    if result.status == "blocked":
        raise HTTPException(422, result.message)
    out = {"status": result.status, "message": result.message, "reason": result.reason,
           "similar": fn.note_json(result.similar) if result.similar else None, "note": None, "replaced": None}
    if result.status != "saved":
        return out
    note = result.note
    stage = active_stage(company)
    say(session, company.id, stage, "founder", "note", note.text, meta={"note_id": note.id, "tag": note.tag})
    if result.replaced:
        say(session, company.id, stage, "system", "system", f"Replaced your earlier note: “{result.replaced.text}”",
            meta={"note_id": note.id, "replaced_id": result.replaced.id})
    say(session, company.id, stage, "system", "system", fn.SAVED, meta={"note_id": note.id})
    await session.commit()
    return {**out, "note": fn.note_json(note), "replaced": fn.note_json(result.replaced) if result.replaced else None}


@router.post("/api/companies/{company_id}/notes")
async def add_note(company_id: int, body: NoteIn, session: AsyncSession = Depends(get_session)):
    company = await get_company(session, company_id)
    return await store_note(session, company, body.text, body.force)


@router.patch("/api/notes/{note_id}")
async def edit_note(note_id: int, company_id: int, body: NotePatch, session: AsyncSession = Depends(get_session)):
    """Changes future prompts only. Documents already approved stay as they are. Logged in the minutes."""
    note = await owned_note(session, note_id, company_id)
    company = await get_company(session, company_id)
    changes = []
    if body.text is not None:
        text = cleaned(body.text, fn.NOTE_LIMIT)
        if fn.has_secret(text):
            raise HTTPException(422, fn.SECRET_ERROR)
        if text != note.text:
            changes.append(f"You edited a note: “{note.text}” is now “{text}”.")
            note.text = text
    if "tag" in body.model_fields_set and body.tag != note.tag:
        note.tag = body.tag
        changes.append(f"You tagged a note as {body.tag or 'no tag'}: “{note.text}”.")
    if body.active is not None and body.active != note.active:
        if body.active and len(await fn.active_notes(session, company_id)) >= fn.MAX_NOTES:
            raise HTTPException(422, fn.LIMIT_ERROR)
        note.active = body.active
        changes.append(f"You {'brought back' if body.active else 'set aside'} a note: “{note.text}”.")
    if changes:
        note.updated_at = now()
        for line in changes:
            say(session, company_id, active_stage(company), "system", "system", line, meta={"note_id": note.id})
        await session.commit()
    return fn.note_json(note)


@router.delete("/api/notes/{note_id}", status_code=204)
async def delete_note(note_id: int, company_id: int, session: AsyncSession = Depends(get_session)):
    note = await owned_note(session, note_id, company_id)
    company = await get_company(session, company_id)
    say(session, company_id, active_stage(company), "system", "system", f"You deleted a note: “{note.text}”. Your team will stop using it.",
        meta={"note_id": note.id})
    await session.delete(note)
    await session.commit()
