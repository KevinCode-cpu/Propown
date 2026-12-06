from fastapi import HTTPException, Request
from sqlalchemy import BigInteger, case, cast, extract, func, or_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import Connection

from .models import account_request_limits

write_methods = frozenset(("POST", "PUT", "PATCH", "DELETE"))
account_limits = {"chat": 45, "cases": 12, "checkout": 24, "listings": 24, "history": 60, "writes": 120}


def request_scope(request: Request) -> str:
    path = request.url.path.rstrip("/")
    if "/conversations/" in path and path.endswith("/messages"):
        return "chat"
    if path.endswith(("/reports", "/disputes")):
        return "cases"
    if "/deals/" in path and path.rsplit("/", 1)[0].endswith("/payments"):
        return "checkout"
    if "/seller/properties/" in path and request.method in ("POST", "PUT"):
        return "listings"
    if path.startswith("/api/v1/users/me/recently-viewed/"):
        return "history"
    return "writes"


def consume_account_request(database: Connection, account_id: str, scope: str) -> None:
    bucket = account_request_limits.c
    minute = cast(func.floor(extract("epoch", func.statement_timestamp()) / 60), BigInteger)
    statement = insert(account_request_limits).values(
        account_id=account_id, scope=scope, window=minute, used=1,
    )
    new_window = bucket.window < statement.excluded.window
    accepted = database.scalar(statement.on_conflict_do_update(
        index_elements=[bucket.account_id, bucket.scope],
        set_={
            "window": func.greatest(bucket.window, statement.excluded.window),
            "used": case((new_window, 1), else_=bucket.used + 1),
        },
        where=or_(new_window, bucket.used < account_limits[scope]),
    ).returning(bucket.used))
    # Keep the quota independent of the handler so failed and successful attempts both count.
    database.commit()
    if accepted is None:
        raise HTTPException(429, "Too many requests. Try again in a minute.", headers={"Retry-After": "60"})
