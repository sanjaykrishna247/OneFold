"""get_stage_status(): where the company file is on its six stages (no arguments)."""
from sqlalchemy import select

from ..db import Session
from ..models import Stage
from .base import NoArgs, Out, Tool, ToolContext


async def run(tc: ToolContext, _: NoArgs) -> Out:
    async with Session() as s:
        stages = (await s.scalars(select(Stage).where(Stage.company_id == tc.company_id).order_by(Stage.order))).all()
    lines = [f"{st.label}: {st.status}" + (f" ({st.goal})" if st.status == "active" else "") for st in stages]
    return Out("\n".join(lines) or "No stages yet.", "checked the stage status")


TOOL = Tool("get_stage_status", "Each stage of the company file (idea, validate, register, comply, launch, grow) and whether it is locked, active or done. No arguments.",
            NoArgs, run, "checked the stage status")
