"""Legal and compliance agent (prompt 3, RAG).
Input: founder profile, approved strategy summary, the task, and retrieved knowledge chunks.
Output: company type and registration checklist ("registration"), or the yearly calendar and privacy
policy draft ("calendar", "privacy"). Every claim cites chunk ids; ids that were not retrieved are dropped."""
from ..rag.retriever import retrieve
from . import blocks as b
from .base import BaseAgent
from .schemas import ComplianceReply

QUERIES = {
    "company_type_and_registration": "company type private limited LLP registration GST Udyam food licence FSSAI startup recognition",
    "annual_compliance_and_privacy": "annual compliance filings returns renewal privacy personal data consent",
}

TOPIC = {"company_type_and_registration": "company type, registration, GST, Udyam and licences",
         "annual_compliance_and_privacy": "yearly compliance filings and personal data rules"}


def sources_text(chunks) -> str:
    return "\n".join(f"{c.chunk_id} | {c.title} | {c.text}" for c in chunks) or "(no sources found)"


def keep_cites(ids: list[str], chunks) -> list[str]:
    """Maps cited chunk ids to source ids, dropping any id that was not in the retrieved set."""
    allowed = {c.chunk_id: c.source_id for c in chunks}
    return list(dict.fromkeys(allowed[i] for i in ids if i in allowed))


class ComplianceAgent(BaseAgent):
    name = "compliance"
    prompt = 3

    async def run(self, ctx, task: str, feedback: str = "") -> tuple[dict[str, dict], str]:
        if not feedback:  # first run of the stage: make sure saved sources are current (tools/turn.py)
            from ..tools.turn import research
            await research(ctx, "compliance", f"{TOPIC[task]} for a {ctx.company.sector} business in {ctx.company.state}: {ctx.company.idea}")
        chunks = await retrieve(f"{QUERIES[task]} {ctx.company.idea} {'food' if ctx.company.sector == 'food' else 'software'}", k=8,
                                agent="compliance", business_type=ctx.company.sector, state=ctx.company.state)
        r = await self.ask(ComplianceReply, user=f"Founder notes: {feedback or 'none'}\nReply with the JSON object now.",
                           **ctx.for_agent("compliance", task=task, retrieved_chunks=sources_text(chunks)))
        o = r.output
        gaps = [b.heading("Not covered by the knowledge base yet"), b.items(o.gaps)] if o.gaps else []
        if task == "company_type_and_registration":
            t = o.recommended_company_type
            doc = b.content(r.why, r.how, [
                b.heading(f"Recommended: {t.type}" if t.type else "Company type"), b.text(" ".join(t.reasons), keep_cites(t.cites, chunks)),
                b.table(["Alternative", "When it is better"], [[a.get("type", ""), a.get("when_better", "")] for a in t.alternatives]) if t.alternatives else {},
                b.heading("Registrations, in order"),
                b.steps([{"title": s.step, "detail": ". ".join(x for x in [
                    f"You need: {', '.join(s.what_you_need)}" if s.what_you_need else "", f"Where: {s.where}" if s.where else "",
                    f"Time: {s.approx_time}" if s.approx_time else ""] if x) + ".", "cites": keep_cites(s.cites, chunks)}
                    for s in sorted(o.checklist, key=lambda s: s.order)]),
                b.heading("If you skip a step") if o.risks_if_skipped else {},
                b.table(["Step", "Risk"], [[x.item, x.risk] for x in o.risks_if_skipped]) if o.risks_if_skipped else {},
                *gaps,
            ])
            return {"registration": doc}, r.boardroom_message
        cited = list(dict.fromkeys(c for item in o.annual_calendar for c in keep_cites(item.cites, chunks)))
        calendar = b.content(r.why, r.how, [
            b.table(["What", "How often"], [[x.item, x.frequency] for x in o.annual_calendar]),
            b.text("Sources for this calendar.", cited) if cited else {}, *gaps])
        privacy = b.content("People should know what you keep about them and why. A short, honest policy builds trust.",
                            ["Delete any line that is not true for you", "Add a real email address for privacy questions",
                             "Ask a lawyer to review it before you publish"],
                            b.markdown(o.privacy_policy_draft) or [b.text("The agent did not draft a policy. Ask for changes to try again.")])
        return {"calendar": calendar, "privacy": privacy}, r.boardroom_message
