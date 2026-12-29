"""Async SQLAlchemy setup. SQLite on your Mac; Postgres (Supabase) when DATABASE_URL points there."""
from collections.abc import AsyncIterator

from sqlalchemy import String, event
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from .config import settings


class Base(DeclarativeBase):
    pass


@event.listens_for(Base, "before_insert", propagate=True)
@event.listens_for(Base, "before_update", propagate=True)
def _fit_strings(mapper, _connection, row) -> None:
    """Postgres refuses text longer than a String(n) column; SQLite never checked. A model's title or a web page's
    heading can run long, so text is cut to the column's size before it is saved, on both databases."""
    for column in mapper.columns:
        limit = getattr(column.type, "length", None)
        if not limit or not isinstance(column.type, String):
            continue
        value = getattr(row, column.key, None)
        if isinstance(value, str) and len(value) > limit:
            setattr(row, column.key, value[: limit - 1] + "…")


def database_url(url: str) -> str:
    """Supabase and Render give `postgres://` or `postgresql://` URLs; SQLAlchemy's async driver needs
    `postgresql+asyncpg://`. SQLite URLs pass through unchanged."""
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+asyncpg://" + url[len(prefix):]
    return url


def make_engine(url: str):
    url = database_url(url)
    if url.startswith("sqlite"):
        engine = create_async_engine(url, connect_args={"timeout": 30})
    else:
        # Postgres (Supabase). The pooler hands each query to any connection, so asyncpg must not cache prepared
        # statements; pre-ping drops connections the pooler closed; a small pool stays under the free-tier limit.
        engine = create_async_engine(url, pool_pre_ping=True, pool_size=5, max_overflow=5, pool_recycle=1800,
                                     connect_args={"statement_cache_size": 0, "command_timeout": 60})
    if url.startswith("sqlite"):
        @event.listens_for(engine.sync_engine, "connect")
        def _pragmas(conn, _record):  # WAL lets the runner write while requests read
            cur = conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA foreign_keys=ON")
            cur.close()
    return engine


engine = make_engine(settings.DATABASE_URL)
Session = async_sessionmaker(engine, expire_on_commit=False)


async def init_db() -> None:
    from . import models  # noqa: F401  (registers the tables)

    settings.STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    (settings.STORAGE_DIR / "images").mkdir(exist_ok=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(add_new_columns)
        await conn.run_sync(add_new_indexes)


def add_new_indexes(conn) -> None:
    """create_all skips indexes on tables that already exist; make any that are missing."""
    for table in Base.metadata.sorted_tables:
        for index in table.indexes:
            index.create(conn, checkfirst=True)


def add_new_columns(conn) -> None:
    """create_all makes new tables but never changes old ones. Columns added after a table was first made are
    added here, so an existing database keeps its data. Every new column is nullable or has a default."""
    from sqlalchemy import inspect, text

    inspector = inspect(conn)
    for table in Base.metadata.sorted_tables:
        if not inspector.has_table(table.name):
            continue
        have = {c["name"] for c in inspector.get_columns(table.name)}
        for column in table.columns:
            if column.name in have:
                continue
            kind = column.type.compile(dialect=conn.dialect)
            default = ""
            if column.default is not None and getattr(column.default, "is_scalar", False):
                value = column.default.arg
                if isinstance(value, bool):  # Postgres wants true/false, SQLite 1/0
                    default = f" DEFAULT {str(value).lower() if conn.dialect.name == 'postgresql' else int(value)}"
                else:
                    default = f" DEFAULT {repr(value)}"
            conn.execute(text(f'ALTER TABLE {table.name} ADD COLUMN "{column.name}" {kind}{default}'))


async def get_session() -> AsyncIterator[AsyncSession]:
    async with Session() as session:
        yield session
