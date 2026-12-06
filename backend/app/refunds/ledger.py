from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import Connection

from ..models import commission_refunds, deal_resolutions


def resolution(database: Connection, deal_id: str):
    return database.execute(select(deal_resolutions).where(
        deal_resolutions.c.deal_id == deal_id,
    )).mappings().one_or_none()


def enqueue(database: Connection, payment_id: str, original: int, policy: str):
    # Round a ten-percent deduction half up to one paisa, preserving the paid total.
    deduction = (original + 5) // 10 if policy == "MUTUAL" else 0
    database.execute(insert(commission_refunds).values(
        id=str(uuid4()), payment_id=payment_id, original_paise=original,
        deduction_paise=deduction, amount_paise=original - deduction, status="QUEUED",
    ).on_conflict_do_nothing(index_elements=[commission_refunds.c.payment_id]))
