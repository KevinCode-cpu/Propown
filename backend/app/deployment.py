from functools import lru_cache
from os import environ
from pathlib import Path
from urllib.parse import urlsplit

from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import SQLAlchemyError

from .config import Settings
from .payments.gateway import payment_provider


@lru_cache
def required_migrations() -> frozenset[str]:
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    return frozenset(ScriptDirectory.from_config(config).get_heads())


def database_ready(database: Connection) -> bool:
    try:
        versions = frozenset(database.scalars(text("SELECT version_num FROM alembic_version")))
        return versions == required_migrations() and bool(database.scalar(text("SELECT PostGIS_Lib_Version()")))
    except SQLAlchemyError:
        return False


def validate_production(settings: Settings, database: Connection) -> None:
    project = settings.firebase_project_id or ""
    if not project or project.startswith("demo-") or settings.allow_firebase_emulator or environ.get("FIREBASE_AUTH_EMULATOR_HOST"):
        raise RuntimeError("Production requires a real Firebase project and disabled emulator support.")
    if not settings.cors_origins or any(not secure_origin(origin) for origin in settings.cors_origins):
        raise RuntimeError("Production requires HTTPS origins in CORS_ORIGINS.")
    if settings.payment_mode != "disabled" and payment_provider(settings) not in ("razorpay_live", "manual_upi"):
        raise RuntimeError("Production checkout requires a configured live payment method.")
    if settings.photo_storage == "s3" and not settings.photo_s3_bucket:
        raise RuntimeError("Set PHOTO_S3_BUCKET for production photo uploads.")
    if not database_ready(database):
        raise HTTPException(503, "Apply the database migrations before starting the production API.")


def secure_origin(origin: str) -> bool:
    if any(character.isspace() for character in origin):
        return False
    try:
        url = urlsplit(origin)
        _ = url.port
    except ValueError:
        return False
    return (
        url.scheme == "https" and bool(url.hostname)
        and url.hostname not in ("localhost", "127.0.0.1", "::1")
        and "*" not in url.netloc and url.username is None and url.password is None
        and not (url.path or url.query or url.fragment)
    )
