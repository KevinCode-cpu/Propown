import re
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url


def is_supabase_host(host: str | None) -> bool:
    return bool(host and host.lower().endswith((".supabase.co", ".pooler.supabase.com")))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[1] / ".env", extra="ignore", hide_input_in_errors=True,
    )

    app_environment: Literal["development", "production"] = "development"
    photo_storage: Literal["database", "s3"] = "database"
    photo_s3_bucket: str | None = None
    photo_s3_region: str = "ap-south-1"
    database_url: str | None = None
    migration_database_url: str | None = None
    cors_origins: list[str] = ["http://127.0.0.1:5175", "http://localhost:5175"]
    firebase_project_id: str | None = None
    allow_firebase_emulator: bool = False
    payment_mode: Literal["disabled", "local_test", "razorpay_test", "razorpay_live", "manual_upi"] = "disabled"
    commission_checkout_paused: bool = False
    upi_payee_id: str | None = None
    upi_qr_png_base64: SecretStr | None = None
    refund_deadline_days: int | None = Field(default=None, gt=0, le=36500)
    availability_active_days: int = Field(default=30, ge=1, le=3650)
    availability_reserved_days: int = Field(default=7, ge=1, le=3650)
    availability_repeat_days: int = Field(default=7, ge=1, le=3650)
    availability_grace_days: int = Field(default=7, ge=1, le=3650)
    razorpay_key_id: str | None = None
    razorpay_key_secret: SecretStr | None = None
    razorpay_webhook_secret: SecretStr | None = None

    @field_validator("database_url", "migration_database_url")
    @classmethod
    def require_postgresql(cls, value: str | None) -> str | None:
        if value is None:
            return None
        address = make_url(value)
        if is_supabase_host(address.host) and address.port not in (None, 5432):
            raise ValueError("Use the Supabase Session pooler or direct connection on port 5432")
        driver = address.drivername
        if driver == "postgresql":
            return "postgresql+psycopg" + value[len(driver):]
        if driver != "postgresql+psycopg":
            raise ValueError("Use a postgresql+psycopg database URL")
        return value


def local_firebase_emulator(settings: Settings, host: str | None) -> bool:
    match = re.fullmatch(r"(?:127\.0\.0\.1|localhost):([1-9][0-9]{0,4})", host or "")
    return bool(
        settings.allow_firebase_emulator and (settings.firebase_project_id or "").startswith("demo-")
        and match and int(match[1]) <= 65535
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
