"""Prints the embedding size of EMBED_MODEL. SQLite keeps vectors as JSON, so this is only needed for Postgres."""
import asyncio

from app.db import init_db
from app.llm.nim_client import client


async def main() -> None:
    await init_db()
    [vector] = await client.embed(["probe"], "passage")
    print(len(vector))

if __name__ == "__main__":
    asyncio.run(main())
