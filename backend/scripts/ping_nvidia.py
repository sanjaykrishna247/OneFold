"""Sends one short chat request to check the key and model ID."""
import asyncio

from app.db import init_db
from app.llm.nim_client import client


async def main() -> None:
    await init_db()
    print(await client.chat([{"role": "user", "content": "Reply with the word ready."}], max_tokens=5))

if __name__ == "__main__":
    asyncio.run(main())
