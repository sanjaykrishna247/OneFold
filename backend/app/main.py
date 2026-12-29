"""FastAPI app: routers, startup (tables, knowledge, the runner) and the health check."""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, update

from .api import advisors, auth, boardroom, calls, companies, knowledge, outputs, pitch
from .auth import guard
from .config import settings
from .db import Session, init_db
from .models import AgentMessage, Company, FounderNote, KnowledgeChunk, Scheme
from .orchestrator.runner import runner
from .rag.ingest import ingest, retag_files
from .services.call_watchdog import watchdog
from .services.founder_notes import MAX_NOTES, NOTE_LIMIT, keyword_tag
from .services.scheme_rules import SCHEMES
from .voice.caller import mark_interrupted

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


async def prepare() -> None:
    await init_db()
    async with Session() as s:
        # A restart stops the queue. Stages remember how far they got, so the founder presses Continue.
        await s.execute(update(Company).values(running=None, paused=False))
        # Replies that were being written when the server stopped: the founder's message stays, with Retry.
        await s.execute(update(AgentMessage).where(AgentMessage.kind == "thinking").values(
            kind="failed", text="The server restarted before this reply was written. Press Retry.", meta={"state": "failed", "retry": True}))
        await migrate_notes(s)
        for row in SCHEMES:
            await s.merge(Scheme(**row, verified_on=None))
        empty = not await s.scalar(select(func.count(KnowledgeChunk.id)))
        await s.commit()
    await mark_interrupted()
    if empty:
        await ingest(embed=False)  # word search works at once; `make ingest` adds embeddings
    else:
        await retag_files()  # chunks from before the tag columns get their tags, keeping their embeddings


LOG_LINES = ("Changes requested on", "Undid the voice approval")


async def migrate_notes(s) -> None:
    """Once per company: notes typed in the old Boardroom box become founder notes (newest 20, up to 300 characters)."""
    for company in (await s.scalars(select(Company).where(Company.notes_migrated.is_(False)))).all():
        old = (await s.scalars(select(AgentMessage).where(AgentMessage.company_id == company.id, AgentMessage.agent == "founder",
                                                          AgentMessage.kind == "note").order_by(AgentMessage.id.desc()))).all()
        kept = [m for m in old if not m.meta and not m.text.startswith(LOG_LINES)][:MAX_NOTES]
        for m in reversed(kept):
            s.add(FounderNote(company_id=company.id, text=m.text[:NOTE_LIMIT], tag=keyword_tag(m.text), created_at=m.created_at, updated_at=m.created_at))
            m.meta = {"legacy_note": True}
        company.notes_migrated = True


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await prepare()
    runner.start()
    watchdog.start()
    yield
    await watchdog.stop()
    await runner.stop()


app = FastAPI(title="OneFold", lifespan=lifespan)
app.middleware("http")(guard)  # every /api call needs a session when LOGIN_EMAIL is set (app/auth.py)
if origins := [o.strip().rstrip("/") for o in settings.FRONTEND_ORIGINS.split(",") if o.strip()]:
    # Only the live stream is called from the Vercel site directly; it reads, so GET without cookies is enough.
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET"], allow_credentials=False)
for module in (auth, companies, outputs, advisors, pitch, calls, boardroom, knowledge):
    app.include_router(module.router)


@app.exception_handler(RequestValidationError)
async def invalid(_request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(str(p) for p in first.get("loc", [])[1:]) or "request"
    return JSONResponse(status_code=422, content={"detail": f"Check {field.replace('_', ' ')}: {first.get('msg', 'it is not valid')}."})


@app.get("/api/health")
async def health():
    return {"status": "ok", "mode": "ai" if settings.ai_enabled else "template", "demo_mode": settings.DEMO_MODE,
            "models": {"chat": settings.LLM_MODEL, "fast": settings.LLM_MODEL_FAST, "embed": settings.EMBED_MODEL} if settings.ai_enabled else None}
