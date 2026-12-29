"""Re-reads knowledge/*.md into knowledge_chunks. Embeds them with NVIDIA when a key is set (`make ingest`)."""
import asyncio

from app.db import init_db
from app.rag.ingest import ingest

if __name__ == "__main__":
    asyncio.run(init_db())
    print(f"{asyncio.run(ingest())} chunks stored.")
