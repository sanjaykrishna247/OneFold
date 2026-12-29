"""fetch_official_page(url): one allowlisted page as clean markdown (main content only), from the 30-day cache when possible."""
from pydantic import BaseModel, Field

from . import official
from .base import Out, Tool, ToolContext
from .official_search import require_knowledge_first


class Args(BaseModel):
    url: str = Field(min_length=8, max_length=500, description="Full URL on an official site, from official_search or a saved source.")


async def run(tc: ToolContext, a: Args) -> Out:
    require_knowledge_first(tc)
    page, fetched = await official.fetch_page(a.url, tc.company_id)
    date = page.fetched_at.date().isoformat()
    title = official.short_title(page.title, page.url)
    text = official.relevant(page.markdown, tc.question or title, 5000)
    cid = tc.cite("page", title, page.url, date, text)
    body = official.as_data("official_page", f'id="{cid}" url="{page.url}" fetched="{date}"', text)
    return Out(f"{cid} is this page. Cite it as {cid}. To keep it for later, call save_to_knowledge with this URL.\n{body}",
               f"read: {title}" + ("" if fetched else " (saved copy)"))


TOOL = Tool("fetch_official_page", "Read one official page (allowlisted domains only) as text. Costs a credit unless read in the last 30 days.",
            Args, run, "read an official page")
