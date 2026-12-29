"""official_search(query): Firecrawl search limited to the official domain allowlist, top 5."""
from pydantic import BaseModel, Field

from . import official
from .base import Out, Tool, ToolContext, ToolError
from .permissions import SOURCE_BOUND


class Args(BaseModel):
    query: str = Field(min_length=3, max_length=200, description="What to look for on official Indian government sites.")


def require_knowledge_first(tc: ToolContext) -> None:
    if tc.agent in SOURCE_BOUND and not tc.searched_knowledge:
        raise ToolError("Search saved sources with search_knowledge first; look online only if nothing relevant or fresh is saved.")


async def run(tc: ToolContext, a: Args) -> Out:
    require_knowledge_first(tc)
    await official.check_credits("official", official.COST["search"])
    found = await official.fc_search(a.query, limit=8, domains=official.official_domains())
    await official.record_credits("official", "official_search", official.COST["search"], a.query, tc.company_id)
    results = [r for r in found if official.is_official(r["url"])][:5]
    if not results:
        return Out("No official page matched. Answer from saved sources, or say it is not in your sources yet.",
                   f"searched official sites: “{a.query}” (nothing found)")
    lines = [f"{tc.cite('official', r['title'] or r['url'], r['url'])} | {r['title']} | {r['url']}\n{r['description'][:300]}" for r in results]
    return Out("Official search results (read a page with fetch_official_page before relying on it):\n\n" + "\n\n".join(lines),
               f"searched official sites: “{a.query}” ({len(results)} found)")


TOOL = Tool("official_search", "Search official Indian government sites (allowlisted domains only). Costs credits; use after search_knowledge.",
            Args, run, "searched official sites")
