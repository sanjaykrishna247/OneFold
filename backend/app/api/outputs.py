"""Documents: approve, ask for changes, edit, versions, ticked steps."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import get_session
from ..models import Company, Output, now
from ..orchestrator.runner import Job, runner, say
from ..schemas import ContentIn, Note, Step, Version
from ..services.approval import approve_output
from ..services.files import output_json, outputs_of, unlock_next

router = APIRouter(tags=["outputs"])


async def get_output(session: AsyncSession, output_id: int) -> Output:
    output = await session.get(Output, output_id)
    if output is None:
        raise HTTPException(404, "This document is no longer in the file.")
    return output


def new_version(output: Output, content: dict) -> None:
    output.history = [*output.history, {"version": output.version, "content": output.content, "saved_at": now().isoformat()}]
    output.content = content
    output.version += 1


@router.get("/api/companies/{company_id}/outputs")
async def list_outputs(company_id: int, stage: str | None = None, session: AsyncSession = Depends(get_session)):
    return [output_json(o) for o in await outputs_of(session, company_id) if not stage or o.stage == stage]


@router.post("/api/outputs/{output_id}/approve")
async def approve(output_id: int, session: AsyncSession = Depends(get_session)):
    output = await get_output(session, output_id)
    if output.approval != "approved":
        await approve_output(session, output)  # also cancels any call or call back about this document
        await session.commit()
    return output_json(output)


@router.post("/api/outputs/{output_id}/reject")
async def reject(output_id: int, body: Note, session: AsyncSession = Depends(get_session)):
    """With the AI, the agent re-writes the document using the note. Without it, the note is pinned for the founder."""
    output = await get_output(session, output_id)
    company = await session.get(Company, output.company_id)
    if company.running:
        raise HTTPException(409, "A department is working. Ask again when it has finished.")
    output.approval, output.founder_note, output.approved_at = "rejected", body.note.strip(), None
    say(session, output.company_id, output.stage, "founder", "note", f"Changes requested on {output.title}: {body.note.strip()}", output.id)
    if settings.ai_enabled:
        company.running = output.agent
        await session.commit()
        await runner.submit(Job("revise", output.company_id, output_id=output.id, note=body.note.strip()))
    else:
        output.approval = "pending"
        say(session, output.company_id, output.stage, output.agent, "note",
            f"Your note is pinned to {output.title}. The agents run on templates until an NVIDIA key is added, so please make this change with Edit.", output.id)
        await session.commit()
    return output_json(output)


@router.post("/api/outputs/{output_id}/reopen")
async def reopen(output_id: int, session: AsyncSession = Depends(get_session)):
    output = await get_output(session, output_id)
    output.approval, output.approved_at = "pending", None
    if output.replaces_id and (old := await session.get(Output, output.replaces_id)) is not None:
        old.superseded = False  # the earlier approved version stands again until this one is decided
    await session.commit()
    return output_json(output)


@router.patch("/api/outputs/{output_id}")
async def edit(output_id: int, body: ContentIn, session: AsyncSession = Depends(get_session)):
    output = await get_output(session, output_id)
    if not isinstance(body.content.get("blocks"), list) or not isinstance(body.content.get("how"), list):
        raise HTTPException(422, "The document is missing its parts. Reload the page and try again.")
    content = {**output.content, **body.content}
    new_version(output, content)
    output.founder_note = None
    await session.commit()
    return output_json(output)


@router.post("/api/outputs/{output_id}/restore")
async def restore(output_id: int, body: Version, session: AsyncSession = Depends(get_session)):
    output = await get_output(session, output_id)
    old = next((h for h in output.history if h["version"] == body.version), None)
    if old is None:
        raise HTTPException(404, "That version is no longer in the file.")
    new_version(output, old["content"])
    await session.commit()
    return output_json(output)


@router.post("/api/outputs/{output_id}/steps")
async def toggle_step(output_id: int, body: Step, session: AsyncSession = Depends(get_session)):
    output = await get_output(session, output_id)
    done = list(output.done_steps)
    output.done_steps = [s for s in done if s != body.step] if body.step in done else [*done, body.step]
    await session.commit()
    return output_json(output)
