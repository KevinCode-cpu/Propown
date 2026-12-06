import asyncio
import logging

from sqlalchemy.exc import SQLAlchemyError

from ..database import get_engine
from .repository import process_due

log = logging.getLogger(__name__)


def sweep(settings):
    with get_engine(settings.database_url).connect() as database:
        return process_due(database, settings)


async def run_worker(settings):
    while True:
        try:
            processed = await asyncio.to_thread(sweep, settings)
        except SQLAlchemyError:
            log.exception("Availability reminders could not be processed")
            processed = 0
        await asyncio.sleep(0 if processed == 100 else 60)
