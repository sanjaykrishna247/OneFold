"""map_official_site(url, search?): the page list of one allowlisted site (a map, never a full crawl)."""
from pydantic import BaseModel, Field

from . import official
from .base import Out, Tool, ToolContext
from .official_search import require_knowledge_first


class Args(BaseModel):
    url: str = Field(min_length=8, max_length=300, description="The site, such as https://foscos.fssai.gov.in")
    search: str | None = Field(default=None, max_length=80, description="Optional words to find matching pages.")


async def run(tc: ToolContext, a: Args) -> Out:
    require_knowledge_first(tc)
    url = official.require_official(a.url)
    await official.check_credits("official", official.COST["map"])
    links = await official.fc_map(url, a.search, limit=50)
    await official.record_credits("official", "map_official_site", official.COST["map"], url, tc.company_id)
    links = [u for u in dict.fromkeys(links) if official.is_official(u)][:25]
    host = official.host_of(url)
    if not links:
        return Out(f"No pages listed for {host}.", f"listed pages on {host} (none)")
    return Out(f"Pages on {host} (read one with fetch_official_page):\n" + "\n".join(links), f"listed pages on {host}")


TOOL = Tool("map_official_site", "List pages of one official site to find the right one. Costs a credit. Never crawls the whole site.",
            Args, run, "listed pages on an official site")
