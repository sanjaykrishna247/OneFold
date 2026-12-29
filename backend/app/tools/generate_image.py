"""generate_image(kind, prompt): one FLUX.1-schnell image for the Pitch kit tray. At most three per reply."""
import random
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..config import settings
from ..db import Session
from ..llm.nim_client import LLMError, client
from ..models import Image
from .base import Out, Tool, ToolContext, ToolError


class Args(BaseModel):
    kind: Literal["logo", "mockup", "hero", "poster", "social", "slide_bg"]
    prompt: str = Field(min_length=5, max_length=400, description="What to draw. No text in the image.")


async def run(tc: ToolContext, a: Args) -> Out:
    if not settings.ai_enabled:
        raise ToolError("Images need an NVIDIA key.")
    seed = random.randint(1, 2**31 - 1)
    try:
        data = await client.image(a.prompt, seed)
    except LLMError as exc:
        raise ToolError(str(exc)) from exc
    async with Session() as s:
        batch = (await s.scalar(select(func.max(Image.batch)).where(Image.company_id == tc.company_id)) or 0) + 1
        image = Image(company_id=tc.company_id, kind=a.kind, style="flux", prompt=a.prompt, seed=seed, batch=batch)
        s.add(image)
        await s.flush()
        path = settings.STORAGE_DIR / "images" / f"{image.id}.jpg"
        path.write_bytes(data)
        image.path = str(path)
        await s.commit()
    return Out(f"Image {image.id} ({a.kind}) is saved in the Pitch kit.", f"drew a {a.kind.replace('_', ' ')} image")


TOOL = Tool("generate_image", "Draw one image (logo, mockup, hero, poster, social, slide_bg) into the Pitch kit. At most 3 per reply.",
            Args, run, "drew an image", per_turn=3)
