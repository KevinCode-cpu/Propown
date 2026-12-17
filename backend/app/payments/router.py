import hashlib
import json
import re
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, ValidationError
from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert as insert_pg
from starlette.concurrency import run_in_threadpool

from ..accounts.router import CompletedAccount, Database, private_response
from ..chat.repository import membership
from ..config import Settings, get_settings
from ..refunds.worker import reconcile_event
from ..models import commission_payments, deals, interest_requests, conversations, payment_webhook_events
from . import repository
from .gateway import ProviderPayment, Razorpay, payment_provider, require_checkout, valid_signature
from .schemas import CheckoutOrder, CheckoutVerification, DealContact, OrderId, PaymentId, PaymentOverview

router = APIRouter(tags=["Commission payments"], dependencies=[Depends(private_response)])
PaymentSettings = Annotated[Settings, Depends(get_settings)]


@router.get("/deals/{deal_id}/payments")
def payment_status(deal_id: UUID, account: CompletedAccount, database: Database, settings: PaymentSettings) -> PaymentOverview:
    deal, member = repository.participant_deal(database, account.id, str(deal_id))
    return repository.overview(
        database, deal, member, repository.party_for(member, account.id), payment_provider(settings),
        checkout_paused=settings.commission_checkout_paused,
    )


@router.post("/deals/{deal_id}/payments/order")
def make_order(deal_id: UUID, account: CompletedAccount, database: Database, settings: PaymentSettings) -> CheckoutOrder:
    require_checkout(settings)
    deal, member = repository.participant_deal(database, account.id, str(deal_id), lock=True)
    gateway = Razorpay(settings)
    payment = repository.ensure_order(
        database, deal, member, repository.party_for(member, account.id), gateway.provider, gateway,
    )
    database.commit()
    return CheckoutOrder(order_id=payment.order_id, key_id=gateway.key_id, amount_paise=payment.amount_paise)


@router.post("/deals/{deal_id}/payments/verify")
def verify(
    deal_id: UUID, proof: CheckoutVerification, account: CompletedAccount, database: Database, settings: PaymentSettings,
) -> PaymentOverview:
    deal, member = repository.participant_deal(database, account.id, str(deal_id), lock=True)
    party = repository.party_for(member, account.id)
    row = repository.payment_rows(database, deal.id).get(party)
    gateway = Razorpay(settings)
    if row is None or row.provider != gateway.provider or row.order_id != proof.razorpay_order_id:
        raise HTTPException(422, "This order does not belong to your commission.")
    signed = f"{row.order_id}|{proof.razorpay_payment_id}".encode()
    if not valid_signature(gateway.secret, signed, proof.razorpay_signature):
        raise HTTPException(422, "The payment signature is invalid.")
    repository.record_payment(database, deal, row, gateway.payment(proof.razorpay_payment_id))
    repository.try_unlock(database, deal, member, gateway.provider, gateway)
    database.commit()
    return repository.overview(database, deal, member, party, gateway.provider)


@router.post("/deals/{deal_id}/payments/refresh")
def refresh(deal_id: UUID, account: CompletedAccount, database: Database, settings: PaymentSettings) -> PaymentOverview:
    deal, member = repository.participant_deal(database, account.id, str(deal_id), lock=True)
    party = repository.party_for(member, account.id)
    row = repository.payment_rows(database, deal.id).get(party)
    gateway = Razorpay(settings)
    if row is None or row.provider != gateway.provider:
        raise HTTPException(409, "There is no Razorpay commission order to check.")
    repository.reconcile_order(database, deal, row, gateway)
    repository.try_unlock(database, deal, member, gateway.provider, gateway)
    database.commit()
    return repository.overview(database, deal, member, party, gateway.provider)


@router.post("/deals/{deal_id}/payments/simulate")
def simulate(deal_id: UUID, account: CompletedAccount, database: Database, settings: PaymentSettings) -> PaymentOverview:
    if payment_provider(settings) != "local_test":
        raise HTTPException(404, "Local test checkout is unavailable.")
    require_checkout(settings)
    deal, member = repository.participant_deal(database, account.id, str(deal_id), lock=True)
    party = repository.party_for(member, account.id)
    row = repository.payment_rows(database, deal.id).get(party)
    if row is None or row.status != "PAID":
        row = repository.ensure_order(database, deal, member, party, "local_test")
        repository.record_payment(database, deal, row, ProviderPayment(
            id=f"pay_local{uuid4().hex}", order_id=row.order_id, amount=row.amount_paise, currency="INR",
            amount_refunded=0, status="captured", captured=True,
        ))
    repository.try_unlock(database, deal, member, "local_test")
    database.commit()
    return repository.overview(database, deal, member, party, "local_test")


@router.get("/deals/{deal_id}/contact")
def contact(deal_id: UUID, account: CompletedAccount, database: Database, settings: PaymentSettings) -> DealContact:
    deal, member = repository.participant_deal(database, account.id, str(deal_id))
    return repository.contact(
        database, deal, member, repository.party_for(member, account.id), payment_provider(settings),
    )


class WebhookPayment(BaseModel):
    id: PaymentId
    order_id: OrderId


def process_webhook(database: Database, settings: Settings, payment: WebhookPayment, event_id: str, digest: str,
                    refund_id: str | None = None) -> None:
    payment_row = database.execute(select(commission_payments).where(
        commission_payments.c.order_id == payment.order_id, commission_payments.c.provider == payment_provider(settings),
    )).mappings().one_or_none()
    if payment_row is None:
        return
    deal = database.execute(select(deals, interest_requests.c.buyer_id).select_from(
        deals.join(conversations).join(interest_requests),
    ).where(deals.c.id == payment_row.deal_id)).mappings().one()
    member = membership(database, deal.buyer_id, deal.conversation_id, lock=True)
    events = payment_webhook_events.c
    if database.scalar(select(events.event_id).where(or_(events.event_id == event_id, events.body_hash == digest))):
        return
    gateway = Razorpay(settings)
    row = repository.payment_rows(database, deal.id)[payment_row.party]
    proof = gateway.payment(payment.id)
    if not repository.matches_order(row, proof):
        raise HTTPException(422, "The gateway payment does not match the commission order.")
    inserted = database.scalar(insert_pg(payment_webhook_events).values(
        event_id=event_id, body_hash=digest, order_id=payment.order_id,
    ).on_conflict_do_nothing().returning(payment_webhook_events.c.event_id))
    if not inserted:
        return
    repository.record_payment(database, deal, row, proof)
    if refund_id:
        reconcile_event(database, gateway, proof.id, refund_id)
    repository.try_unlock(database, deal, member, gateway.provider, gateway)
    database.commit()


@router.post("/payments/razorpay/webhook", status_code=204)
async def webhook(
    request: Request, database: Database, settings: PaymentSettings,
    signature: Annotated[str, Header(alias="X-Razorpay-Signature")] = "",
    event_id: Annotated[str, Header(alias="X-Razorpay-Event-Id")] = "",
) -> Response:
    if payment_provider(settings) not in ("razorpay_test", "razorpay_live"):
        raise HTTPException(404, "Razorpay webhooks are unavailable.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > 256 * 1024:
            raise HTTPException(413, "The webhook payload is too large.")
        body.extend(chunk)
    raw = bytes(body)
    if not valid_signature(settings.razorpay_webhook_secret.get_secret_value(), raw, signature):
        raise HTTPException(401, "The webhook signature is invalid.")
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", event_id):
        raise HTTPException(422, "A valid webhook event ID is required.")
    try:
        event = json.loads(raw)
        if not isinstance(event, dict):
            raise ValueError
        if event.get("event") not in ("payment.captured", "payment.failed", "order.paid",
                                     "refund.created", "refund.failed", "refund.processed"):
            return Response(status_code=204)
        payment = WebhookPayment.model_validate(event["payload"]["payment"]["entity"])
        refund_id = None
        if event["event"].startswith("refund."):
            refund = event["payload"]["refund"]["entity"]
            refund_id = refund["id"]
            if refund["payment_id"] != payment.id or not re.fullmatch(r"rfnd_[A-Za-z0-9]{1,56}", refund_id):
                raise ValueError
    except (KeyError, TypeError, ValueError, ValidationError) as error:
        raise HTTPException(422, "The webhook payment payload is invalid.") from error
    await run_in_threadpool(
        process_webhook, database, settings, payment, event_id, hashlib.sha256(raw).hexdigest(), refund_id,
    )
    return Response(status_code=204)
