"""list_pending_documents(): documents waiting for the founder's decision (no arguments)."""
from sqlalchemy import select

from ..db import Session
from ..models import Output
from .base import NoArgs, Out, Tool, ToolContext


async def run(tc: ToolContext, _: NoArgs) -> Out:
    async with Session() as s:
        rows = (await s.scalars(select(Output).where(Output.company_id == tc.company_id, Output.approval == "pending",
                                                     Output.superseded.is_(False)).order_by(Output.id))).all()
    if not rows:
        return Out("Nothing is waiting for the founder's decision.", "checked documents waiting for you")
    lines = [f"D{o.id} | {o.title} | version {o.version} | by {o.agent} | {o.stage} stage" for o in rows]
    return Out("\n".join(lines), f"checked documents waiting for you ({len(rows)})")


TOOL = Tool("list_pending_documents", "Documents filed for the founder that wait for approval, with their ids. No arguments.",
            NoArgs, run, "checked documents waiting for you")
