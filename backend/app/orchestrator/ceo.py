"""CEO agent (prompt 1). Input: the founder's profile. Output: a one-line business summary, a welcome
note and, for each of the six stages, a goal and focus points written for this business."""
from ..agents.base import BaseAgent
from ..agents.schemas import CeoReply


class CeoAgent(BaseAgent):
    name = "ceo"
    prompt = 1

    async def plan(self, profile: str) -> CeoReply:
        return await self.ask(CeoReply, company_profile=profile)


ceo = CeoAgent()
