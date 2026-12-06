from collections.abc import Iterator
from functools import lru_cache

from fastapi import HTTPException
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Connection, Engine, make_url
from sqlalchemy.exc import OperationalError

from .config import get_settings, is_supabase_host


def set_propown_search_path(connection, _record) -> None:
    autocommit = connection.autocommit
    connection.autocommit = True
    try:
        with connection.cursor() as cursor:
            cursor.execute("SET SESSION search_path TO propown, extensions")
    finally:
        connection.autocommit = autocommit


@lru_cache
def get_engine(database_url: str) -> Engine:
    address = make_url(database_url)
    if not is_supabase_host(address.host):
        return create_engine(address, pool_pre_ping=True, connect_args={"connect_timeout": 5})

    if address.port not in (None, 5432):
        raise ValueError("Use the Supabase Session pooler or direct connection on port 5432")
    if address.query.get("sslmode") not in ("require", "verify-ca", "verify-full"):
        address = address.update_query_dict({"sslmode": "require"})
    engine = create_engine(address, pool_pre_ping=True, pool_size=3, max_overflow=2,
                           connect_args={"connect_timeout": 10})
    event.listen(engine, "connect", set_propown_search_path, insert=True)
    return engine


def database_connection() -> Iterator[Connection]:
    url = get_settings().database_url
    if not url:
        raise HTTPException(503, "The database is not configured.")
    try:
        with get_engine(url).connect() as connection:
            yield connection
    except OperationalError as exc:
        raise HTTPException(503, "The database is temporarily unavailable.") from exc
