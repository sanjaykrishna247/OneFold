"""match_schemes(): the rule-based scheme matches for this company (no arguments, no credits)."""
from ..services import scheme_rules
from .base import NoArgs, Out, Tool, ToolContext


async def run(tc: ToolContext, _: NoArgs) -> Out:
    rows = scheme_rules.match(tc.ctx.company)
    lines = [f"{r['scheme']} ({r['authority']}): {r['status']}. {r['why']} Next: {r['next_step']}" for r in rows]
    return Out("Scheme matches from fixed rules (the Scheme matcher has the sourced report):\n" + "\n".join(lines), "checked scheme matches")


TOOL = Tool("match_schemes", "Which government schemes may fit this company, from fixed rules. No arguments.", NoArgs, run, "checked scheme matches")
