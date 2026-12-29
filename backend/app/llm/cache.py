"""Prompt-hash cache in the llm_cache table. Replaying a demo costs zero API calls."""
import hashlib
import json
from typing import Any

from ..db import Session
from ..models import LlmCache


def cache_key(kind: str, model: str, payload: Any) -> str:
    raw = json.dumps({"kind": kind, "model": model, "payload": payload}, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(raw.encode()).hexdigest()


async def get(key: str) -> Any | None:
    async with Session() as s:
        row = await s.get(LlmCache, key)
        return row.response if row else None


async def forget(key: str) -> None:
    async with Session() as s:
        row = await s.get(LlmCache, key)
        if row is not None:
            await s.delete(row)
            await s.commit()


async def put(key: str, model: str, response: Any) -> None:
    async with Session() as s:
        await s.merge(LlmCache(key=key, model=model, response=response))
        await s.commit()
