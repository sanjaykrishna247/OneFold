"""web_search(query): Firecrawl search on the open web. Lower trust than official sources; once per reply,
always cited as a web source, and under its own credit cap so official lookups keep their credits."""
from pydantic import BaseModel, Field

from . import official
from .base import Out, Tool, ToolContext


class Args(BaseModel):
    query: str = Field(min_length=3, max_length=200, description="What to look up on the web.")


async def run(tc: ToolContext, a: Args) -> Out:
    await official.check_credits("web", official.COST["search"])
    found = await official.fc_search(a.query, limit=5)
    await official.record_credits("web", "web_search", official.COST["search"], a.query, tc.company_id)
    if not found:
        return Out("The web search found nothing.", f"searched the web: “{a.query}” (nothing found)")
    lines = [f"{tc.cite('web', r['title'] or r['url'], r['url'])} | web source (lower trust) | {r['title']} | {r['url']}\n"
             f"{official.clean(r['description'])[:300]}" for r in found[:5]]
    body = official.as_data("web_results", f'query="{a.query[:80]}"', "\n\n".join(lines))
    return Out(f"Cite any fact you use from these by its W id and say it is from the web.\n{body}", f"searched the web: “{a.query}”")


TOOL = Tool("web_search", "Search the open web (lower trust than official sources). Once per reply. Cite results as web sources.",
            Args, run, "searched the web", per_turn=1)
