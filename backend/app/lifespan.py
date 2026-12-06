import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI

from .availability.worker import run_worker as availability_worker
from .config import get_settings
from .database import get_engine
from .deployment import validate_production
from .payments.gateway import payment_provider
from .refunds.worker import run_worker as refund_worker


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    if settings.app_environment == "production":
        if not settings.database_url:
            raise RuntimeError("Production requires DATABASE_URL.")
        def check_startup():
            with get_engine(settings.database_url).connect() as database:
                validate_production(settings, database)
        await asyncio.to_thread(check_startup)
    tasks = []
    if settings.database_url:
        tasks.append(asyncio.create_task(availability_worker(settings)))
        if payment_provider(settings) in ("local_test", "razorpay_live", "razorpay_test"):
            tasks.append(asyncio.create_task(refund_worker(settings)))
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        for task in tasks:
            with suppress(asyncio.CancelledError):
                await task
