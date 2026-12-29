"""The one place a document is approved: the Approve button, the confirm card and a voice approval all come here.

It marks the document approved, opens the next stage when the stage is complete, and then drops any call or
call back about that document, so the founder is never called about something already approved."""
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import Company, Output, now
from ..orchestrator.runner import say
from .files import outputs_of, unlock_next


async def retire_replaced(session: AsyncSession, output: Output) -> None:
    """A new version filed from the Boardroom takes the old approved one's place only once it is approved itself."""
    if output.replaces_id:
        old = await session.get(Output, output.replaces_id)
        if old is not None:
            old.superseded = True


async def approve_output(session: AsyncSession, output: Output) -> None:
    """Does not commit, so the caller can add its own changes to the same transaction."""
    if output.approval == "approved":
        return
    from ..voice.caller import cancel_calls_about

    output.approval, output.approved_at, output.founder_note = "approved", now(), None
    await retire_replaced(session, output)
    company = await session.get(Company, output.company_id)
    await session.flush()
    note = unlock_next(company, await outputs_of(session, company.id), output.stage)
    if note:
        say(session, company.id, output.stage, "ceo", "note", note)
    await cancel_calls_about(session, output)
