"""Marketing agent (prompt 4).
Input: founder profile, approved strategy, customer feedback from the Boardroom, founder notes.
Output: brand brief, landing page copy and a 30-day plan with channels and launch emails, filed as three
documents ("brand-brief", "landing-copy", "launch-plan") from one call."""
from . import blocks as b
from .base import BaseAgent
from .schemas import MarketingReply


class MarketingAgent(BaseAgent):
    name = "marketing"
    prompt = 4
    max_tokens = 4000

    async def run(self, ctx, task: str, feedback: str = "") -> tuple[dict[str, dict], str]:
        r = await self.ask(MarketingReply, **ctx.for_agent("marketing", feedback=feedback))
        o = r.output
        brief = o.brand_brief
        landing = o.landing_page
        docs = {
            "brand-brief": b.content(r.why, r.how, [
                b.heading("Our promise"), b.text(brief.positioning_statement),
                b.heading("Personality"), b.items(brief.brand_personality), b.heading("How we sound"), b.text(brief.tone_of_voice),
                b.heading("Tagline options"), b.items(brief.tagline_options),
                *([b.heading("Name ideas"), b.items(brief.name_ideas)] if brief.name_ideas else [])]),
            "landing-copy": b.content(r.why, r.how, [
                b.heading(landing.headline), b.text(landing.subheadline),
                *[x for s in landing.sections for x in (b.heading(s.title), b.text(s.body))],
                b.heading("Button"), b.text(landing.primary_cta)]),
            "launch-plan": b.content(r.why, r.how, [
                b.heading("Where to spend"), b.table(["Channel", "Why", "Share of budget"], [[c.channel, c.why, f"{c.budget_share_percent:g}%"] for c in o.channels]),
                b.heading("30 days of posts"), b.table(["Day", "Where", "Idea", "Format"], [[d.day, d.platform, d.idea, d.format] for d in o.content_plan_30_days]),
                *([b.heading("Launch emails")] + [x for e in o.launch_emails for x in (b.heading(e.subject), b.text(e.body))] if o.launch_emails else [])]),
        }
        return docs, r.boardroom_message
