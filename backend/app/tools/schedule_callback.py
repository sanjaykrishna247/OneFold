"""schedule_callback(minutes): ask the CEO call to ring back later. The usual call rules still decide:
the founder must have opted in, quiet hours and pauses are respected, and only waiting documents trigger a call."""
from datetime import timedelta

from pydantic import BaseModel, Field
from sqlalchemy import select

from ..db import Session
from ..models import CallSettings, now
from .base import Out, Tool, ToolContext, ToolError


class Args(BaseModel):
    minutes: int = Field(ge=5, le=240, description="Minutes from now, 5 to 240.")


async def run(tc: ToolContext, a: Args) -> Out:
    async with Session() as s:
        prefs = await s.scalar(select(CallSettings).where(CallSettings.company_id == tc.company_id))
        if prefs is None or not prefs.opted_in or not prefs.phone_e164:
            raise ToolError("Calls are off for this founder. They can turn them on in Calls.")
        prefs.callback_at = now() + timedelta(minutes=a.minutes)
        await s.commit()
    return Out(f"Call back set for {a.minutes} minutes from now. Quiet hours and pauses still apply, and it only rings "
               "if a document is waiting.", f"set a call back in {a.minutes} minutes")


TOOL = Tool("schedule_callback", "Ring the founder back in N minutes about waiting documents, within the usual call rules.",
            Args, run, "set a call back", per_turn=1)
