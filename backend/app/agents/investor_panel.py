"""Investor panel (prompt 8).
ask(): the next investor asks one new question about the pitch kit.
score(): the final verdict on the founder's answers, or on the pitch kit alone for "investor-review"."""
from . import blocks as b
from .base import BaseAgent
from .schemas import InvestorAsk, InvestorScore

NAMES = {"sceptic": "The sceptic", "tech": "The tech investor", "market": "The market expert"}
ANGLES = {"sceptic": "Risk and competition", "tech": "Product and scale", "market": "Customers and pricing"}


class InvestorPanelAgent(BaseAgent):
    name = "investor_panel"
    prompt = 8

    async def ask_question(self, pitch_kit: str, transcript: str) -> dict:
        r = await self.ask(InvestorAsk, pitch_kit=pitch_kit, transcript=transcript or "(none yet)", mode="ask")
        key = next((k for k in NAMES if k in r.investor.lower()), "sceptic")
        return {"investor": NAMES[key], "angle": ANGLES[key], "question": r.question}

    async def score(self, pitch_kit: str, transcript: str) -> InvestorScore:
        return await self.ask(InvestorScore, pitch_kit=pitch_kit, transcript=transcript or "(no live session yet: judge the pitch kit)", mode="score")

    async def run(self, ctx, task: str, feedback: str = "") -> tuple[dict[str, dict], str]:
        s = await self.score(ctx.approved_summary(), "")
        doc = b.content("Hard questions are cheaper in practice than in the real room. Where the panel pushes is where your evidence is thin.",
                        ["Answer the six questions in the investor room", "Rewrite the slide behind your weakest point", "Practise again with real numbers"],
                        [b.heading("The panel's view"), b.text(s.verdict), b.heading("What is working"), b.items(s.top_strengths),
                         b.heading("What to fix"), b.items(s.top_fixes),
                         b.table(["Area", "Score out of 10"], [[k.replace("_", " ").capitalize(), f"{v:g}"] for k, v in s.scores.items()])])
        return {"investor-review": doc}, s.verdict.split(". ")[0][:200]
