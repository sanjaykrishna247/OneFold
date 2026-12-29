"""The runner: one queue, one job at a time, so the free tier is never hit in parallel.
Each stage is a script of Boardroom lines. A line either files a document or is a short remark.
With an NVIDIA key the agents write both; without one the template kit fills them in."""
import asyncio
import logging
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select

from ..agents.base import BaseAgent
from ..agents.customer_panel import PersonaGenerator
from ..agents.registry import AGENTS, NAMES, WRITER
from ..agents.schemas import Reaction
from ..config import settings
from ..db import Session
from ..fallback.templates import kit
from ..llm.nim_client import LLMError
from ..models import AgentMessage, Company, FounderNote, Output, Persona, Stage, Task, now
from .ceo import ceo
from .context import CompanyContext, summarise

log = logging.getLogger(__name__)


class ReactionAgent(BaseAgent):
    """Prompt 10: one short reaction from the next agent at a handoff."""
    name = "reaction"
    prompt = 10
    fast = True


reaction_agent = ReactionAgent()


@dataclass
class Job:
    kind: str  # "plan", "stage", "revise" or "message"
    company_id: int
    stage: str = ""
    output_id: int = 0
    note: str = ""
    message_id: int = 0  # for "message": the Boardroom placeholder that becomes the reply


async def load_context(session, company_id: int) -> CompanyContext:
    company = await session.get(Company, company_id)
    if company is None:
        raise LookupError(company_id)
    outputs = list((await session.scalars(select(Output).where(Output.company_id == company_id, Output.superseded.is_(False)).order_by(Output.id))).all())
    messages = list((await session.scalars(select(AgentMessage).where(AgentMessage.company_id == company_id).order_by(AgentMessage.id))).all())
    notes = list((await session.scalars(select(FounderNote).where(FounderNote.company_id == company_id, FounderNote.active.is_(True))
                                        .order_by(FounderNote.created_at.desc(), FounderNote.id.desc()))).all())
    return CompanyContext(company=company, stages=list(company.stages), outputs=outputs, messages=messages, notes=notes)


def say(session, company_id: int, stage: str, agent: str, kind: str, text: str, output_id: int | None = None) -> None:
    session.add(AgentMessage(company_id=company_id, stage=stage, agent=agent, kind=kind, text=text, output_id=output_id))


def file_document(session, company_id: int, template: dict[str, Any], content: dict[str, Any], source: str) -> Output:
    output = Output(company_id=company_id, kind=template["id"], stage=template["stage"], agent=template["agent"],
                    segment=template["segment"], title=template["title"], content=content, source=source, history=[], done_steps=[])
    session.add(output)
    return output


class Runner:
    def __init__(self) -> None:
        self.queue: asyncio.Queue[Job] = asyncio.Queue()
        self.worker: asyncio.Task | None = None
        self.current: Job | None = None
        self.delay = settings.TEMPLATE_DELAY_S

    def start(self) -> None:
        if self.worker is None or self.worker.done():
            self.worker = asyncio.create_task(self._work())

    async def stop(self) -> None:
        if self.worker:
            self.worker.cancel()
            self.worker = None

    async def submit(self, job: Job) -> None:
        self.start()
        await self.queue.put(job)

    def busy_for(self, company_id: int) -> bool:
        """True when a job for this company is running or waiting, so a new message replies after it."""
        jobs = [self.current, *list(self.queue._queue)]  # noqa: SLF001  asyncio.Queue has no public peek
        return any(j is not None and j.company_id == company_id for j in jobs)

    async def idle(self) -> None:
        """Tests: waits until every queued job has finished."""
        await self.queue.join()

    async def _work(self) -> None:
        while True:
            job = await self.queue.get()
            self.current = job
            try:
                await {"plan": self._plan, "stage": self._stage, "revise": self._revise, "message": self._message}[job.kind](job)
            except LookupError:
                pass  # the company was deleted while its job waited
            except Exception:  # noqa: BLE001  one broken job must not stop the queue
                log.exception("Job %s failed", job)
                await self._fail(job, "Something went wrong on our side. Press Continue to try again.")
            finally:
                self.current = None
                self.queue.task_done()

    async def _fail(self, job: Job, message: str, agent: str = "ceo") -> None:
        async with Session() as s:
            company = await s.get(Company, job.company_id)
            if company is None:
                return
            company.running = None
            say(s, job.company_id, job.stage or "idea", "ceo", "flag", f"{NAMES.get(agent, agent)} could not finish. {message}")
            await s.commit()

    async def _message(self, job: Job) -> None:
        """A founder's Boardroom message: one agent writes one reply (orchestrator/messages.py)."""
        from .messages import answer
        await answer(job.message_id)

    async def _plan(self, job: Job) -> None:
        """CEO writes the welcome note and the stage goals for this business."""
        async with Session() as s:
            ctx = await load_context(s, job.company_id)
            ctx.company.running = "ceo"
            await s.commit()
            try:
                plan = await ceo.plan(ctx.profile())
            except LLMError as exc:
                ctx.company.running = None
                say(s, ctx.company.id, "idea", "ceo", "flag", f"The CEO could not plan the stages, so the standard plan is used. {exc}")
                await s.commit()
                return
            ctx.company.welcome_note = plan.welcome_note
            ctx.company.business_summary = plan.business_summary
            for stage in ctx.stages:
                planned = next((p for p in plan.stages if p.key == stage.key), None)
                if planned:
                    stage.goal, stage.focus = planned.goal.rstrip("."), planned.focus
            if plan.risks_to_watch:
                say(s, ctx.company.id, "idea", "ceo", "note", "Risks to watch: " + "; ".join(r.strip().rstrip(".;") for r in plan.risks_to_watch) + ".")
            ctx.company.running = None
            await s.commit()

    async def _stage(self, job: Job) -> None:
        memo: dict[tuple[str, str], tuple[dict[str, dict], str]] = {}
        while True:
            async with Session() as s:
                ctx = await load_context(s, job.company_id)
                company = ctx.company
                stage = next(st for st in ctx.stages if st.key == job.stage)
                templates = kit(company)
                lines = templates["script"][job.stage]
                if stage.played >= len(lines):
                    company.running = None
                    await s.commit()
                    return
                line = lines[stage.played]
                company.running = line["agent"]
                await s.commit()
                if company.paused:
                    await asyncio.sleep(0.3)
                    continue
                try:
                    if settings.ai_enabled:
                        await self._ai_line(s, ctx, stage, line, templates, memo)
                    else:
                        await asyncio.sleep(self.delay)
                        await s.refresh(company)
                        if company.paused:
                            continue
                        output_id = None
                        if line.get("files"):
                            template = templates["documents"][line["files"]]
                            output = file_document(s, company.id, template, template["content"], "template")
                            await s.flush()
                            output_id = output.id
                        say(s, company.id, job.stage, line["agent"], line["kind"], line["text"], output_id)
                except LLMError as exc:
                    await s.rollback()
                    await self._fail(job, str(exc), line["agent"])
                    return
                stage.played += 1
                await s.commit()

    async def _ai_line(self, s, ctx: CompanyContext, stage: Stage, line: dict, templates: dict, memo: dict) -> None:
        company = ctx.company
        key = line.get("files")
        if not key:
            if line["agent"] == "customer_panel":
                await self._ensure_personas(s, ctx)
            lines = [m for m in ctx.messages if m.kind in ("proposal", "flag", "revision", "question", "note")]
            last = lines[-1].text if lines else f"The founder opened the file: {company.idea}"
            last_agent = lines[-1].agent if lines else "founder"
            r = await reaction_agent.ask(Reaction, next_agent=NAMES[line["agent"]], prev_agent=NAMES.get(last_agent, last_agent), prev_summary=last)
            say(s, company.id, stage.key, line["agent"], r.kind, r.text)
            return
        agent_name, task = WRITER[key]
        task_row = Task(company_id=company.id, stage_key=stage.key, agent=agent_name, title=templates["documents"][key]["title"], status="running")
        s.add(task_row)
        first = (agent_name, task) not in memo
        if first:
            memo[(agent_name, task)] = await AGENTS[agent_name].run(ctx, task)
        docs, message = memo[(agent_name, task)]
        output = file_document(s, company.id, templates["documents"][key], docs[key], "ai")
        await s.flush()
        task_row.status = "waiting_approval"
        text = message if first and message else f"{output.title} is ready for your approval."
        say(s, company.id, stage.key, line["agent"], "revision" if line["kind"] == "revision" else "proposal", text, output.id)

    async def _ensure_personas(self, s, ctx: CompanyContext) -> None:
        if (await s.scalars(select(Persona).where(Persona.company_id == ctx.company.id))).first():
            return
        icp = ctx.approved_summary("strategy")
        for p in await PersonaGenerator().generate(icp, ctx.company.business_summary or ctx.company.idea):
            s.add(Persona(company_id=ctx.company.id, name=p["name"], profile=p))

    async def _revise(self, job: Job) -> None:
        """The agent re-writes one document with the founder's note, as a new version."""
        async with Session() as s:
            output = await s.get(Output, job.output_id)
            if output is None:
                return
            ctx = await load_context(s, output.company_id)
            ctx.company.running = output.agent
            await s.commit()
            agent_name, task = WRITER[output.kind]
            try:
                docs, _ = await AGENTS[agent_name].run(ctx, task, feedback=f"The founder asked for this change: {job.note}")
            except LLMError as exc:
                ctx.company.running = None
                output.approval = "pending"
                say(s, ctx.company.id, output.stage, output.agent, "note", f"I could not revise {output.title}. {exc}", output.id)
                await s.commit()
                return
            output.history = [*output.history, {"version": output.version, "content": output.content, "saved_at": now().isoformat()}]
            output.content, output.version, output.approval, output.source = docs[output.kind], output.version + 1, "pending", "ai"
            ctx.company.running = None
            say(s, ctx.company.id, output.stage, output.agent, "revision", f"Revised {output.title} to answer your note: {job.note}", output.id)
            await s.commit()


runner = Runner()
__all__ = ["runner", "Job", "summarise"]
