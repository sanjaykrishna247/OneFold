"""Scheme Matcher agent (prompt 9, RAG on knowledge/schemes only).
Input: founder profile and retrieved scheme chunks.
Output: "scheme-report" with each scheme's status, reason, benefits from sources and next step."""
from ..rag.retriever import retrieve
from . import blocks as b
from .base import BaseAgent
from .compliance import keep_cites, sources_text
from .schemas import SchemeReply


class SchemeMatcherAgent(BaseAgent):
    name = "scheme_matcher"
    prompt = 9

    async def run(self, ctx, task: str, feedback: str = "") -> tuple[dict[str, dict], str]:
        topic = f"startup scheme eligibility funding {ctx.company.state} {ctx.company.sector}"
        if not feedback:  # first run of the stage: make sure saved sources are current (tools/turn.py)
            from ..tools.turn import research
            await research(ctx, "scheme_matcher", f"government schemes for a {ctx.company.sector} startup in {ctx.company.state}")
        files = await retrieve(topic, k=8, prefix="schemes/")
        saved = [c for c in await retrieve(topic, k=8, agent="scheme_matcher", business_type=ctx.company.sector, state=ctx.company.state)
                 if c.origin == "live"]
        chunks = list({c.chunk_id: c for c in [*saved, *files]}.values())[:8]
        r = await self.ask(SchemeReply, **ctx.for_agent("scheme_matcher", retrieved_chunks=sources_text(chunks)))
        matches = [{"id": f"m{i}", "scheme": m.scheme, "authority": "", "status": m.status, "why": m.why, "benefits": m.benefits,
                    "next_step": m.next_step, "cites": keep_cites(m.cites, chunks)} for i, m in enumerate(r.matches)]
        doc = b.content("Government schemes can bring money, mentoring or easier loans. Each has its own conditions, so start with the likeliest one.",
                        ["Finish startup recognition first", "Open each official page and read the current conditions", "Apply to one scheme at a time"],
                        [b.steps([{"title": f"{m['scheme']}: {m['status']}", "detail": f"{m['why']} Next: {m['next_step']}", "cites": m["cites"]}
                                  for m in matches if m["status"] != "not eligible"])], data=matches)
        return {"scheme-report": doc}, r.boardroom_message
