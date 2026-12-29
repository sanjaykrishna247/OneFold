"""Planner agent (prompt 2), key "strategy": planning and strategy in one desk.
Input: founder profile, CEO focus for the stage, and feedback (customer reactions or the founder's note).
Output: lean canvas, first customer (ICP), competitor types, revenue model and five validation questions,
returned as one document: "lean-canvas" in the Idea stage, "positioning" when revising in Validate."""
from . import blocks as b
from .base import BaseAgent
from .schemas import StrategyReply

CELLS = [("problem", "Problem", "problem"), ("solution", "Solution", "solution"), ("value", "Unique value", "unique_value"),
         ("edge", "Unfair advantage", "unfair_advantage"), ("customers", "Customers", "customer_segments"),
         ("metrics", "Key metrics", "key_metrics"), ("channels", "Channels", "channels"), ("costs", "Costs", "cost_structure"),
         ("revenue", "Revenue", "revenue_streams")]


class StrategyAgent(BaseAgent):
    name = "strategy"
    prompt = 2

    async def run(self, ctx, task: str, feedback: str = "") -> tuple[dict[str, dict], str]:
        r = await self.ask(StrategyReply, **ctx.for_agent("strategy", feedback=feedback))
        o = r.output
        canvas = o.lean_canvas.model_dump()
        cells = [{"area": area, "title": title, "items": v if isinstance(v := canvas[field], list) else [v]} for area, title, field in CELLS]
        icp = o.icp
        who = ", ".join(x for x in [icp.age_range, icp.location, icp.income_band] if x)
        doc = b.content(r.why, r.how, [
            {"type": "canvas", "cells": cells},
            b.heading(f"Your first customer: {icp.name}" if icp.name else "Your first customer"), b.text(who),
            b.items([f"Habit: {h}" for h in icp.habits] + [f"Pain: {p}" for p in icp.pain_points] + [f"Reach them: {w}" for w in icp.where_to_reach]),
            b.heading("Competitors"), b.table(["Type", "Strength", "Gap we fill"], [[c.type, c.strength, c.gap_we_fill] for c in o.competitors]) if o.competitors else {},
            b.heading("How we earn"), b.text(o.revenue_model),
            b.heading("Five questions to ask real customers"), b.items(o.validation_questions),
        ])
        return {"positioning" if task == "revision" else "lean-canvas": doc}, r.boardroom_message
