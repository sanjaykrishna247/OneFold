"""get_company_profile(): the founder's company as every agent sees it (no arguments)."""
from .base import NoArgs, Out, Tool, ToolContext


async def run(tc: ToolContext, _: NoArgs) -> Out:
    return Out(tc.ctx.profile(), "checked the company profile")


TOOL = Tool("get_company_profile", "The founder's company profile: idea, sector, city, state, team, budget and notes. No arguments.",
            NoArgs, run, "checked the company profile")
