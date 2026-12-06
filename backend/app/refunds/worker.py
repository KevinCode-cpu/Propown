import asyncio
import logging
from datetime import timedelta

import httpx
from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.exc import SQLAlchemyError

from ..config import Settings
from ..database import get_engine
from ..models import commission_payments, commission_refunds, conversations, deals
from ..payments.gateway import Razorpay, payment_provider

refunds = commission_refunds.c
payments = commission_payments.c
active = ("QUEUED", "PENDING")
log = logging.getLogger(__name__)


def gateway_result(gateway, row):
    if row.provider_ref:
        result = gateway.refund_status(row.provider_ref)
    else:
        prior = gateway.lookup_refunds(row.payment_id)
        matching = [item for item in prior if item.receipt == row.id]
        if len(matching) == 1:
            result = matching[0]
        elif prior:
            # A separate refund already exists on this payment. Reconcile it manually.
            return "REVIEW", None
        else:
            payment = gateway.payment(row.payment_id)
            if (payment.amount_refunded or not payment.captured or payment.status != "captured"
                    or payment.amount != row.original_paise or payment.order_id != row.order_id):
                return "REVIEW", None
            result = gateway.refund(row.payment_id, row.amount_paise, row.id)
    return checked_result(row, result)


def checked_result(row, result):
    if (result.payment_id != row.payment_id or result.receipt != row.id or result.amount != row.amount_paise
            or (row.provider_ref and row.provider_ref != result.id)):
        return "REVIEW", row.provider_ref
    return result.status.upper(), result.id


def save_result(database, row, status, ref):
    database.execute(update(commission_refunds).where(refunds.id == row.id).values(
        status=status, provider_ref=ref, updated_at=func.clock_timestamp(),
        next_check=func.clock_timestamp() + timedelta(minutes=1),
    ))
    if status == "PROCESSED":
        database.execute(update(commission_payments).where(
            payments.payment_id == row.payment_id, payments.status != "REFUNDED",
        ).values(status="PARTIALLY_REFUNDED" if row.deduction_paise else "REFUNDED"))


def reconcile_event(database, gateway, payment_id, refund_id):
    row = database.execute(select(commission_refunds).where(refunds.payment_id == payment_id)).mappings().one_or_none()
    if not row:
        return
    result = gateway.refund_status(refund_id)
    if result.id != refund_id or result.receipt != row.id:
        return
    save_result(database, row, *checked_result(row, result))


def process_due(database, settings: Settings, deal_id: str | None = None):
    provider = payment_provider(settings)
    if provider not in ("local_test", "razorpay_live", "razorpay_test"):
        return
    query = select(refunds.id, deals.c.conversation_id).select_from(
        commission_refunds.join(commission_payments).join(deals)
    ).where(refunds.status.in_(active), refunds.next_check <= func.clock_timestamp(), payments.provider == provider)
    if deal_id:
        query = query.where(payments.deal_id == deal_id)
    candidates = database.execute(query.order_by(refunds.next_check, refunds.id).limit(20)).all()
    for refund_id, conversation_id in candidates:
        # All financial mutations acquire the same conversation lock first.
        locked = database.scalar(select(conversations.c.id).where(
            conversations.c.id == conversation_id,
        ).with_for_update(skip_locked=True))
        if not locked:
            database.commit()
            continue
        row = database.execute(select(commission_refunds, payments.order_id).select_from(
            commission_refunds.join(commission_payments)
        ).where(refunds.id == refund_id, refunds.status.in_(active),
                refunds.next_check <= func.clock_timestamp())).mappings().one_or_none()
        if not row:
            database.commit()
            continue
        status, ref = row.status, row.provider_ref
        try:
            if provider == "local_test":
                status, ref = "PROCESSED", "rfnd_local" + row.id.replace("-", "")
            else:
                status, ref = gateway_result(Razorpay(settings), row)
        except HTTPException as error:
            cause = error.__cause__
            if isinstance(cause, httpx.HTTPStatusError) and cause.response.status_code in (400, 401, 403, 404, 422):
                # Recover a lost creation response on the next pass before classifying a duplicate receipt.
                if cause.response.status_code != 400 or "duplicate" not in cause.response.text.lower():
                    status = "REVIEW"
            log.warning("Refund %s gateway check deferred or requires review", row.id)
        save_result(database, row, status, ref)
        database.commit()


def sweep(settings):
    with get_engine(settings.database_url).connect() as database:
        process_due(database, settings)


async def run_worker(settings):
    while True:
        try:
            await asyncio.to_thread(sweep, settings)
        except SQLAlchemyError:
            log.exception("Refund queue unavailable")
        await asyncio.sleep(15)
