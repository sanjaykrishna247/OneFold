"""get_document(id): one document of this company (never another company's)."""
from pydantic import BaseModel, Field

from ..db import Session
from ..models import Output
from ..orchestrator.context import summarise
from .base import Out, Tool, ToolContext, ToolError


class Args(BaseModel):
    id: int = Field(description="The document id, such as 12 (from D12).")


async def run(tc: ToolContext, a: Args) -> Out:
    async with Session() as s:
        o = await s.get(Output, a.id)
    if o is None or o.company_id != tc.company_id:
        raise ToolError(f"There is no document {a.id} in this company file.")
    cid = tc.cite("document", o.title, f"/documents/{o.id}")
    return Out(f"{cid} | {o.title} | version {o.version} | {o.approval}\n{summarise(o, 2500)}", f"read: {o.title}")


TOOL = Tool("get_document", "Read one of this company's documents by id: its why, steps and content.", Args, run, "read a document")
