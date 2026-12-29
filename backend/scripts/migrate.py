"""Creates the tables and loads the knowledge base (`make migrate`)."""
import asyncio

from app.main import prepare

if __name__ == "__main__":
    asyncio.run(prepare())
    print("Tables ready.")
