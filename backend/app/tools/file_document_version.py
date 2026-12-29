"""file_document_version(document_id, changes): files a new PENDING version of one of this agent's documents.
It never approves: the founder decides, and the usual email and call reminders follow."""
from pydantic import BaseModel, Field

from ..config import settings
from ..db import Session
from ..models import Output
from .base import Out, Tool, ToolContext, ToolError


class Args(BaseModel):
    document_id: int = Field(description="The id of the document to revise (from D12, use 12).")
    changes: str = Field(min_length=5, max_length=800, description="What to change, in the founder's words.")


async def run(tc: ToolContext, a: Args) -> Out:
    from ..agents.registry import AGENTS, WRITER
    from ..orchestrator.messages import file_version
    if not settings.ai_enabled:
        raise ToolError("Rewriting a document needs an NVIDIA key.")
    if tc.filed:
        raise ToolError("One new version per reply. Tell the founder it is filed.")
    async with Session() as s:
        old = await s.get(Output, a.document_id)
        if old is None or old.company_id != tc.company_id or old.superseded:
            raise ToolError(f"There is no current document {a.document_id} in this company file.")
        writer, task = WRITER.get(old.kind, (None, None))
        if writer != tc.agent:
            raise ToolError(f"{old.title} belongs to another department; only its writer can file a new version.")
        docs, _ = await AGENTS[writer].run(tc.ctx, task, feedback=f"The founder asked for this change in the Boardroom: {a.changes}")
        new = file_version(s, old, docs[old.kind])
        await s.commit()
        tc.filed = {"output_id": new.id, "version": new.version, "title": old.title}
    return Out(f"Filed version {new.version} of {old.title} (D{new.id}). It is pending: the founder approves it, not you.",
               f"filed version {new.version} of {old.title} for your approval")


TOOL = Tool("file_document_version", "File a new version of one of your own documents for the founder's approval. Never approves.",
            Args, run, "filed a new version", per_turn=1)
