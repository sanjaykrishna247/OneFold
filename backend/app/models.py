"""Database tables (CLAUDE.md section 6). JSON columns hold structured content; embeddings are JSON
lists because SQLite has no vector type."""
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Index, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, deferred, mapped_column, relationship

from .db import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


class Company(Base):
    __tablename__ = "companies"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    founder_name: Mapped[str] = mapped_column(String(80))
    idea: Mapped[str] = mapped_column(String(200))
    sector: Mapped[str] = mapped_column(String(10))
    city: Mapped[str] = mapped_column(String(80))
    state: Mapped[str] = mapped_column(String(80))
    team_size: Mapped[int] = mapped_column(Integer)
    budget_inr: Mapped[int] = mapped_column(Integer)
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False)
    welcome_note: Mapped[str] = mapped_column(Text, default="")
    business_summary: Mapped[str] = mapped_column(Text, default="")
    running: Mapped[str | None] = mapped_column(String(30), nullable=True)
    paused: Mapped[bool] = mapped_column(Boolean, default=False)
    chosen_image_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Contact details from the onboarding form (optional). Files opened before this have none: no calls, no emails.
    email: Mapped[str | None] = mapped_column(String(254), nullable=True)
    phone_e164: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # Notes typed before the notes table existed are copied into it once (main.prepare).
    notes_migrated: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    stages: Mapped[list["Stage"]] = relationship(order_by="Stage.order", cascade="all, delete-orphan", lazy="selectin")


class Stage(Base):
    __tablename__ = "stages"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(20))
    label: Mapped[str] = mapped_column(String(40))
    goal: Mapped[str] = mapped_column(Text)
    focus: Mapped[list[str]] = mapped_column(JSON, default=list)
    order: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(10), default="locked")
    # Script lines already played. A stopped stage carries on from here.
    played: Mapped[int] = mapped_column(Integer, default=0)
    total: Mapped[int] = mapped_column(Integer, default=0)


class Task(Base):
    __tablename__ = "tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    stage_key: Mapped[str] = mapped_column(String(20))
    agent: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(20), default="queued")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Output(Base):
    __tablename__ = "outputs"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(40))  # template key, such as "registration"
    stage: Mapped[str] = mapped_column(String(20))
    agent: Mapped[str] = mapped_column(String(30))
    segment: Mapped[str] = mapped_column(String(20))
    title: Mapped[str] = mapped_column(String(200))
    content: Mapped[dict[str, Any]] = mapped_column(JSON)
    version: Mapped[int] = mapped_column(Integer, default=1)
    approval: Mapped[str] = mapped_column(String(10), default="pending")
    founder_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    history: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    done_steps: Mapped[list[str]] = mapped_column(JSON, default=list)
    source: Mapped[str] = mapped_column(String(10), default="template")  # "template" or "ai"
    # A change asked for in the Boardroom files a new row; an approved document is never edited in place.
    # The old row is hidden (superseded) once the new version is approved, or at once if it was never approved.
    replaces_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    superseded: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class AgentMessage(Base):
    __tablename__ = "agent_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    stage: Mapped[str] = mapped_column(String(20))
    agent: Mapped[str] = mapped_column(String(30))
    # proposal, flag, revision, question, note (agent lines and founder notes); message (founder), reply (agent),
    # thinking (a reply being written), failed (a reply that could not be written), system (a grey line)
    kind: Mapped[str] = mapped_column(String(10))
    text: Mapped[str] = mapped_column(Text)
    output_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Extra facts for the page: mentions, cites, the note a line belongs to, the message a reply answers.
    meta: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    client_key: Mapped[str | None] = mapped_column(String(64), nullable=True)  # idempotency key from the page
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class FounderNote(Base):
    """Something the team should remember. Active notes go into every agent's prompt, newest first."""
    __tablename__ = "founder_notes"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(Text)
    tag: Mapped[str | None] = mapped_column(String(12), nullable=True)  # fact, constraint, preference, decision
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    replaced_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Persona(Base):
    __tablename__ = "personas"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    type: Mapped[str] = mapped_column(String(10), default="customer")
    name: Mapped[str] = mapped_column(String(80))
    profile: Mapped[dict[str, Any]] = mapped_column(JSON)


class KnowledgeChunk(Base):
    """One passage an agent may cite. Rows come from knowledge/*.md (origin "file") or from an official page
    an agent saved (origin "live"). The tag columns are what per-agent folders and hybrid search filter on:
    a NULL tag means "applies to everyone" (all agents, every business type, India-wide)."""
    __tablename__ = "knowledge_chunks"
    __table_args__ = (Index("ix_chunks_scope", "agent", "business_type", "state"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    chunk_id: Mapped[str] = mapped_column(String(80), unique=True)  # "gst#2", or "live-3f9a1c2b7d#0"
    source_id: Mapped[str] = mapped_column(String(40), index=True)
    source_file: Mapped[str] = mapped_column(String(120))  # "gst.md", "schemes/msme.md" or "live/fssai.gov.in"
    title: Mapped[str] = mapped_column(String(200))
    text: Mapped[str] = mapped_column(Text)
    source_url: Mapped[str] = mapped_column(String(300), index=True)
    verified_on: Mapped[str | None] = mapped_column(String(20), nullable=True)  # date a person or a fetch last checked it
    embedding: Mapped[list[float] | None] = mapped_column(JSON, nullable=True)
    # Scope tags (NULL = everyone). agent: "all", or the agent whose folder/RAG it belongs to.
    agent: Mapped[str | None] = mapped_column(String(30), nullable=True)
    business_type: Mapped[str | None] = mapped_column(String(10), nullable=True)  # tech, food
    state: Mapped[str | None] = mapped_column(String(80), nullable=True)  # "Tamil Nadu"; NULL = India-wide
    topic: Mapped[str | None] = mapped_column(String(40), nullable=True)  # gst, fssai, schemes... (folder or file)
    # Provenance and freshness: where it came from, when it was fetched, and a hash to skip unchanged pages.
    origin: Mapped[str] = mapped_column(String(10), default="file")  # file or live
    fetched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    content_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    # Ready for hybrid search + rerank: normalised words and their count (for BM25), and which model made the vector.
    terms: Mapped[str | None] = mapped_column(Text, nullable=True)
    term_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    embedding_model: Mapped[str | None] = mapped_column(String(80), nullable=True)
    position: Mapped[int] = mapped_column(Integer, default=0)  # order of the passage within its page or file


class ToolCall(Base):
    """One tool an agent used: the log behind the grey lines under a Boardroom reply."""
    __tablename__ = "tool_calls"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    message_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)  # the reply it was used for
    agent: Mapped[str] = mapped_column(String(30))
    tool: Mapped[str] = mapped_column(String(40))
    args_summary: Mapped[str] = mapped_column(String(300), default="")
    label: Mapped[str] = mapped_column(String(200), default="")  # "read: FSSAI licensing page"
    ok: Mapped[bool] = mapped_column(Boolean, default=True)
    error: Mapped[str | None] = mapped_column(String(300), nullable=True)
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class FirecrawlUsage(Base):
    """Credits spent with Firecrawl. bucket "official" (Legal, Scheme matcher) or "web" (web_search, its own cap)."""
    __tablename__ = "firecrawl_usage"
    id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[str] = mapped_column(String(10), index=True)  # 2026-12-24, on the founder's clock
    month: Mapped[str] = mapped_column(String(7), index=True)  # 2026-12
    bucket: Mapped[str] = mapped_column(String(10))
    tool: Mapped[str] = mapped_column(String(40))
    credits: Mapped[int] = mapped_column(Integer)
    target: Mapped[str] = mapped_column(String(300), default="")  # the query or URL (never the key)
    company_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class FetchedPage(Base):
    """An official page fetched through Firecrawl, kept 30 days so the same URL is not paid for twice."""
    __tablename__ = "fetched_pages"
    id: Mapped[int] = mapped_column(primary_key=True)
    url: Mapped[str] = mapped_column(String(500), unique=True)
    final_url: Mapped[str] = mapped_column(String(500))
    title: Mapped[str] = mapped_column(String(300), default="")
    markdown: Mapped[str] = mapped_column(Text)  # cleaned: scripts, navigation and instruction-like lines removed
    content_hash: Mapped[str] = mapped_column(String(64), index=True)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Scheme(Base):
    __tablename__ = "schemes"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    authority: Mapped[str] = mapped_column(String(120))
    eligibility: Mapped[dict[str, Any]] = mapped_column(JSON)
    benefits: Mapped[str] = mapped_column(Text)
    source_url: Mapped[str] = mapped_column(String(300))
    verified_on: Mapped[str | None] = mapped_column(String(20), nullable=True)


IN_DB = "db"  # Image.path when the picture is stored in Image.data


class Image(Base):
    __tablename__ = "images"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    style: Mapped[str] = mapped_column(String(20))  # "drawn" style name, or "flux" for a generated file
    prompt: Mapped[str] = mapped_column(Text)
    seed: Mapped[int] = mapped_column(Integer)
    path: Mapped[str | None] = mapped_column(String(300), nullable=True)  # IN_DB, or an older file on disk
    # The JPEG itself, kept in the database so it survives hosts whose disk is wiped on restart (Render).
    # Deferred: lists of images never load the bytes.
    data: Mapped[bytes | None] = deferred(mapped_column(LargeBinary, nullable=True))
    batch: Mapped[int] = mapped_column(Integer, default=0)

    def keep(self, jpeg: bytes) -> None:
        self.data, self.path = jpeg, IN_DB
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class PitchSession(Base):
    __tablename__ = "pitch_sessions"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    questions: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    answers: Mapped[list[str]] = mapped_column(JSON, default=list)
    result: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class CallSettings(Base):
    """One row per company: who to call and when calls are allowed (CALL_FEATURE.md section 5)."""
    __tablename__ = "call_settings"
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True)
    phone_e164: Mapped[str] = mapped_column(String(20), default="")
    opted_in: Mapped[bool] = mapped_column(Boolean, default=False)
    provider: Mapped[str] = mapped_column(String(10), default="browser")
    quiet_hours: Mapped[str] = mapped_column(String(20), default="")
    paused_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    callback_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # "call me in 10 minutes"
    callback_output_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # the document that call back is about
    email_opt_in: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class CallLog(Base):
    __tablename__ = "call_logs"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    trigger: Mapped[str] = mapped_column(String(10))  # watchdog, simulate, callback, fallback
    provider: Mapped[str] = mapped_column(String(10))  # browser or bolna
    status: Mapped[str] = mapped_column(String(20))
    phone_masked: Mapped[str] = mapped_column(String(24), default="")
    execution_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    briefing: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    script: Mapped[str] = mapped_column(Text, default="")
    transcript: Mapped[str] = mapped_column(Text, default="")
    duration_s: Mapped[float | None] = mapped_column(Float, nullable=True)
    cost: Mapped[float | None] = mapped_column(Float, nullable=True)
    recording_url: Mapped[str | None] = mapped_column(String(400), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    intent: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    # pending_confirm, confirmed, dismissed, voice_approved, undone, none
    intent_status: Mapped[str] = mapped_column(String(20), default="none")
    briefed_output_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # the document the call is about
    voice_approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class EmailLog(Base):
    """One row per document emailed to the founder. A row that is sent or in the outbox stops a second email."""
    __tablename__ = "email_logs"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    output_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    trigger: Mapped[str] = mapped_column(String(10))  # filed or call
    to: Mapped[str] = mapped_column(String(254))
    subject: Mapped[str] = mapped_column(String(300))
    html: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10))  # sent, outbox, failed
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    resend_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class LlmCache(Base):
    __tablename__ = "llm_cache"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    model: Mapped[str] = mapped_column(String(120))
    response: Mapped[Any] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


__all__ = ["Company", "Stage", "Task", "Output", "AgentMessage", "Persona", "KnowledgeChunk", "Scheme", "Image",
           "PitchSession", "FounderNote", "CallSettings", "CallLog", "EmailLog", "LlmCache", "ToolCall", "FirecrawlUsage",
           "FetchedPage", "Float"]
