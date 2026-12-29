"""Pitch agent (prompt 5).
Input: every approved output, matched schemes and investor feedback.
Output: the Pitch Kit ("pitch-kit"): slides, elevator pitch, one-pager, deck prompt, brand palette and
image prompts. The kit itself is kept in the document's `data` for the Pitch kit page."""
from . import blocks as b
from .base import BaseAgent
from .schemas import PitchReply


class PitchAgent(BaseAgent):
    name = "pitch"
    prompt = 5
    max_tokens = 4000

    async def run(self, ctx, task: str, feedback: str = "") -> tuple[dict[str, dict], str]:
        r = await self.ask(PitchReply, **ctx.for_agent("pitch", feedback=feedback))
        o = r.output
        kit = {"slides": [{"n": i + 1, "title": s.title, "headline": s.headline, "bullets": s.bullets[:3], "speaker_notes": s.speaker_notes,
                           "why_this_slide": s.why_this_slide} for i, s in enumerate(o.slides)],
               "elevator_pitch": o.elevator_pitch, "deck_tool_prompt": o.deck_tool_prompt,
               "palette": [c.model_dump() for c in o.brand_palette[:4]] or None,
               "fonts": {"heading": o.font_suggestion.get("heading", ""), "body": o.font_suggestion.get("body", "")},
               "image_prompts": [p.model_dump() for p in o.image_prompts]}
        doc = b.content(r.why, r.how, [b.heading("Elevator pitch"), b.text(o.elevator_pitch), b.heading("One-pager"), *b.markdown(o.one_pager),
                                       b.heading("Report outline"), b.items(o.report_outline)], data=kit)
        return {"pitch-kit": doc}, r.boardroom_message
