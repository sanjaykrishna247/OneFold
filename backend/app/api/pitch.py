"""Pitch kit, logo images and investor practice sessions."""
import random
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..agents.investor_panel import InvestorPanelAgent
from ..config import settings
from ..db import get_session
from ..fallback.templates import kit
from ..llm.nim_client import LLMError, client
from ..models import IN_DB, Image, Output, PitchSession
from ..orchestrator.context import summarise
from ..schemas import Answer, ImageIn
from ..services.pitch_score import score_pitch
from .companies import get_company

router = APIRouter(tags=["pitch"])
QUESTIONS = 6
SAMPLE_LOGOS = [("ear", "An ear of millet growing out of a round seed"), ("kolam", "A kolam pattern of loops and dots"),
                ("tin", "A snack tin with a spiral murukku on the lid")]
DRAWN = [("letter", "Your initial cut out of a solid shape"), ("bloom", "Petals repeated around a centre"), ("weave", "Woven blocks in your brand colours")]


def image_json(i: Image, letter: str) -> dict:
    return {"id": i.id, "kind": i.kind, "style": i.style, "prompt": i.prompt, "seed": i.seed, "batch": i.batch,
            "url": f"/api/images/{i.id}/file" if i.path else None,
            "drawn_id": None if i.path else (i.style if i.style in {"ear", "kolam", "tin"} else f"{i.style}:{i.seed}:{letter}")}


async def pitch_output(session: AsyncSession, company_id: int) -> Output | None:
    return (await session.scalars(select(Output).where(Output.company_id == company_id, Output.kind == "pitch-kit", Output.superseded.is_(False)).order_by(Output.id))).first()


@router.get("/api/companies/{company_id}/pitch")
async def pitch(company_id: int, session: AsyncSession = Depends(get_session)):
    company = await get_company(session, company_id)
    await ensure_first_logos(session, company)
    template = kit(company)["pitch"]
    output = await pitch_output(session, company_id)
    data = (output.content.get("data") if output else None) or {}
    merged = {**template, **{k: v for k, v in data.items() if v}}
    images = (await session.scalars(select(Image).where(Image.company_id == company_id, Image.kind == "logo").order_by(Image.id.desc()))).all()
    latest = max((i.batch for i in images), default=None)
    letter = (company.name.strip()[:1] or "S").upper()
    chosen = await session.get(Image, company.chosen_image_id) if company.chosen_image_id else None
    return {**merged, "filed": output is not None, "output_id": output.id if output else None,
            "logos": [image_json(i, letter) for i in reversed(images) if i.batch == latest],
            "chosen": image_json(chosen, letter) if chosen else None}


@router.post("/api/companies/{company_id}/images")
async def generate_images(company_id: int, body: ImageIn, session: AsyncSession = Depends(get_session)):
    """Three new options. With a key FLUX.1-schnell draws them; without one the app draws simple marks."""
    company = await get_company(session, company_id)
    batch = (await session.scalar(select(func.max(Image.batch)).where(Image.company_id == company_id)) or 0) + 1
    if settings.ai_enabled:
        output = await pitch_output(session, company_id)
        prompts = [p["prompt"] for p in ((output.content.get("data") or {}).get("image_prompts", []) if output else []) if p.get("kind") == body.kind]
        base = f"Flat vector {body.kind} for {company.name}, {company.idea}. Simple shapes, plain background, no text."
        for i in range(3):
            seed = random.randint(1, 2**31 - 1)
            prompt = prompts[i % len(prompts)] if prompts else base
            try:
                data = await client.image(prompt, seed)
            except LLMError as exc:
                raise HTTPException(503, str(exc)) from exc
            image = Image(company_id=company_id, kind=body.kind, style="flux", prompt=prompt, seed=seed, batch=batch)
            session.add(image)
            await session.flush()
            image.keep(data)
    else:
        for style, label in DRAWN:
            session.add(Image(company_id=company_id, kind=body.kind, style=style, prompt=label, seed=random.randint(1, 10**6), batch=batch))
    await session.commit()
    return await pitch(company_id, session)


async def ensure_first_logos(session: AsyncSession, company) -> None:
    if not await session.scalar(select(func.count(Image.id)).where(Image.company_id == company.id)):
        options = SAMPLE_LOGOS if company.is_sample else DRAWN
        for style, label in options:
            session.add(Image(company_id=company.id, kind="logo", style=style, prompt=label, seed=1, batch=0))
        await session.commit()


@router.get("/api/companies/{company_id}/images")
async def list_images(company_id: int, session: AsyncSession = Depends(get_session)):
    company = await get_company(session, company_id)
    await ensure_first_logos(session, company)
    return (await pitch(company_id, session))["logos"]


@router.post("/api/images/{image_id}/choose")
async def choose(image_id: int, session: AsyncSession = Depends(get_session)):
    image = await session.get(Image, image_id)
    if image is None:
        raise HTTPException(404, "That image is no longer in the file.")
    company = await get_company(session, image.company_id)
    company.chosen_image_id = image.id
    await session.commit()
    return await pitch(company.id, session)


@router.get("/api/images/{image_id}/file")
async def image_file(image_id: int, session: AsyncSession = Depends(get_session)):
    image = await session.get(Image, image_id)
    if image is None or not image.path:
        raise HTTPException(404, "No picture file for this image.")
    if image.path == IN_DB:
        jpeg = await session.scalar(select(Image.data).where(Image.id == image_id))
        if not jpeg:
            raise HTTPException(404, "No picture file for this image.")
        return Response(jpeg, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})
    if not Path(image.path).exists():  # an older picture saved on a disk this server no longer has
        raise HTTPException(404, "This picture was saved on another computer. Generate it again.")
    return FileResponse(image.path, media_type="image/jpeg")


def transcript(s: PitchSession) -> str:
    return "\n".join(f"{q['investor']}: {q['question']}\nFounder: {a}" for q, a in zip(s.questions, s.answers))


async def kit_text(session: AsyncSession, company_id: int) -> str:
    output = await pitch_output(session, company_id)
    return summarise(output, 2000) if output else "(no pitch kit yet)"


def session_json(s: PitchSession) -> dict:
    return {"id": s.id, "index": len(s.answers), "total": QUESTIONS, "question": s.questions[len(s.answers)] if len(s.questions) > len(s.answers) else None,
            "result": s.result, "answers": s.answers, "questions": s.questions, "created_at": s.created_at.isoformat()}


@router.get("/api/companies/{company_id}/pitch/sessions")
async def sessions(company_id: int, session: AsyncSession = Depends(get_session)):
    rows = await session.scalars(select(PitchSession).where(PitchSession.company_id == company_id, PitchSession.result.is_not(None)).order_by(PitchSession.id))
    return [{"id": s.id, "overall": s.result["overall"], "at": s.created_at.isoformat()} for s in rows]


@router.post("/api/companies/{company_id}/pitch/session")
async def start_session(company_id: int, session: AsyncSession = Depends(get_session)):
    company = await get_company(session, company_id)
    s = PitchSession(company_id=company.id, questions=[], answers=[])
    if settings.ai_enabled:
        try:
            s.questions = [await InvestorPanelAgent().ask_question(await kit_text(session, company_id), "")]
        except LLMError as exc:
            raise HTTPException(503, str(exc)) from exc
    else:
        s.questions = kit(company)["questions"][:QUESTIONS]
    session.add(s)
    await session.commit()
    return session_json(s)


@router.post("/api/pitch/sessions/{session_id}/answer")
async def answer(session_id: int, body: Answer, session: AsyncSession = Depends(get_session)):
    s = await session.get(PitchSession, session_id)
    if s is None:
        raise HTTPException(404, "That practice session has ended. Start a new one.")
    if s.result:
        return session_json(s)
    s.answers = [*s.answers, body.text.strip()]
    try:
        if len(s.answers) >= QUESTIONS:
            if settings.ai_enabled:
                r = await InvestorPanelAgent().score(await kit_text(session, s.company_id), transcript(s))
                checks = score_pitch(s.answers)
                s.result = {**checks, "overall": round(r.overall), "verdict": r.verdict, "method": "ai",
                            "top_strengths": r.top_strengths, "top_fixes": r.top_fixes}
            else:
                s.result = score_pitch(s.answers)
        elif settings.ai_enabled:
            s.questions = [*s.questions, await InvestorPanelAgent().ask_question(await kit_text(session, s.company_id), transcript(s))]
    except LLMError as exc:
        s.answers = s.answers[:-1]
        raise HTTPException(503, str(exc)) from exc
    await session.commit()
    return session_json(s)
