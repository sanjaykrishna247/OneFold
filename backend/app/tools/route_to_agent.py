"""route_to_agent(agent, question): the CEO hands the founder's question to one department (once per message).
That department then answers in the Boardroom as its own reply."""
from typing import Literal

from pydantic import BaseModel, Field

from ..db import Session
from ..models import AgentMessage, Company
from .base import Out, Tool, ToolContext, ToolError

LABEL = {"strategy": "Planner", "compliance": "Legal", "marketing": "Marketing", "pitch": "Pitch",
         "customer_panel": "Customer panel", "investor_panel": "Investor panel", "scheme_matcher": "Scheme matcher"}


class Args(BaseModel):
    agent: Literal["strategy", "compliance", "marketing", "pitch", "customer_panel", "investor_panel", "scheme_matcher"]
    question: str = Field(min_length=3, max_length=500, description="The question, as that department should hear it.")


async def run(tc: ToolContext, a: Args) -> Out:
    from ..orchestrator.messages import active_stage, say
    from ..orchestrator.runner import Job, runner
    if tc.message_id is None:
        raise ToolError("Hand-offs only work in the Boardroom.")
    if tc.routed:
        raise ToolError("Only one hand-off per message.")
    async with Session() as s:
        message = await s.get(AgentMessage, tc.message_id)
        company = await s.get(Company, tc.company_id)
        if message is None or message.company_id != tc.company_id or company is None:
            raise ToolError("The founder's message was not found.")
        line = say(s, company.id, active_stage(company), a.agent, "thinking", f"{LABEL[a.agent]} is preparing an answer…",
                   meta={"reply_to": message.id, "state": "thinking", "handoff_from": "ceo", "route_question": a.question})
        await s.commit()
        line_id = line.id
    tc.routed = a.agent
    await runner.submit(Job("message", tc.company_id, message_id=line_id))
    return Out(f"Handed to {LABEL[a.agent]}; they will answer the founder next. Say so in one sentence.",
               f"handed the question to {LABEL[a.agent]}")


TOOL = Tool("route_to_agent", "Hand the founder's question to the department best placed to answer. Once per message.",
            Args, run, "handed the question on", per_turn=1)
