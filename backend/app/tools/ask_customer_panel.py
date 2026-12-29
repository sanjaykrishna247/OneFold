"""ask_customer_panel(question): three of the company's simulated customers answer. Once per reply."""
from pydantic import BaseModel, Field

from ..db import Session
from ..llm.nim_client import LLMError
from .base import Out, Tool, ToolContext, ToolError


class Args(BaseModel):
    question: str = Field(min_length=3, max_length=300, description="One question for the customers.")


async def run(tc: ToolContext, a: Args) -> Out:
    from ..agents.customer_panel import PersonaVoice
    from ..api.advisors import personas_of
    company = tc.ctx.company
    async with Session() as s:
        people = (await personas_of(s, company))[:3]
    if not people:
        raise ToolError("This company has no customer personas yet.")
    voice, lines = PersonaVoice(), []
    for p in people:
        try:
            r = await voice.answer(p, company.business_summary or company.idea, a.question)
            lines.append(f"{p['name']} ({p['age']}, {p['context']}): {r.answer} [would buy: {r.would_buy}]")
        except LLMError:
            lines.append(f"{p['name']}: (no answer just now)")
    return Out("Simulated customers (validate with real customers):\n" + "\n".join(lines), "asked the customer panel")


TOOL = Tool("ask_customer_panel", "Ask three simulated customers one question. Once per reply. Their answers are simulated.",
            Args, run, "asked the customer panel", per_turn=1)
