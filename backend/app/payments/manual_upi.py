from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from ..accounts.router import CompletedAccount, Database, private_response
from ..admin.access import Admin, audit
from ..deals.repository import touch_conversation
from ..models import commission_payments, commission_refunds, conversations, deals, interest_requests
from ..refunds.ledger import enqueue, resolution
from ..refunds.worker import save_result
from . import repository
from .gateway import payment_provider, require_checkout
from .router import PaymentSettings
from .schemas import Party, PaymentOverview

router = APIRouter(tags=["Manual UPI payments"], dependencies=[Depends(private_response)])
BankReference = Annotated[str, Field(pattern=r"^[0-9]{12}$")]


class ReferenceSubmission(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    reference: BankReference


class ReceiptReview(ReferenceSubmission):
    decision: Literal["verify", "reject"]
    reason: str = Field(min_length=3, max_length=1000)


class RefundConfirmation(ReferenceSubmission):
    reason: str = Field(min_length=3, max_length=1000)


class UpiInstructions(BaseModel):
    payee_id: str
    qr_png_base64: str
    amount_paise: int
    overview: PaymentOverview


def require_upi(settings: PaymentSettings) -> None:
    if payment_provider(settings) != "manual_upi":
        raise HTTPException(409, "Manual UPI checkout is unavailable.")


@router.post("/deals/{deal_id}/payments/upi/start")
def start(deal_id: UUID, account: CompletedAccount, database: Database, settings: PaymentSettings) -> UpiInstructions:
    require_checkout(settings)
    require_upi(settings)
    deal, member = repository.participant_deal(database, account.id, str(deal_id), lock=True)
    party = repository.party_for(member, account.id)
    existing = repository.payment_rows(database, deal.id).get(party)
    if existing and existing.status == "PROCESSING" and existing.bank_reference:
        raise HTTPException(409, "Your reference is already awaiting verification.")
    row = repository.ensure_order(database, deal, member, party, "manual_upi")
    database.commit()
    return UpiInstructions(
        payee_id=settings.upi_payee_id,
        qr_png_base64=settings.upi_qr_png_base64.get_secret_value(),
        amount_paise=row.amount_paise,
        overview=repository.overview(database, deal, member, party, "manual_upi"),
    )


@router.post("/deals/{deal_id}/payments/upi/reference")
def submit_reference(
    deal_id: UUID, form: ReferenceSubmission, account: CompletedAccount, database: Database, settings: PaymentSettings,
) -> PaymentOverview:
    require_upi(settings)
    deal, member = repository.participant_deal(database, account.id, str(deal_id), lock=True)
    party = repository.party_for(member, account.id)
    row = repository.payment_rows(database, deal.id).get(party)
    if row is None or row.provider != "manual_upi":
        raise HTTPException(409, "Open the UPI payment instructions for this commission first.")
    if row.status in ("PROCESSING", "PAID") and row.bank_reference == form.reference:
        return repository.overview(database, deal, member, party, "manual_upi")
    if row.status not in ("PROCESSING", "FAILED") or (row.status == "PROCESSING" and row.bank_reference):
        raise HTTPException(409, "This commission already has a payment reference under review or a completed payment.")
    database.execute(update(commission_payments).where(
        commission_payments.c.order_id == row.order_id,
    ).values(bank_reference=form.reference, status="PROCESSING"))
    touch_conversation(database, deal.conversation_id)
    database.commit()
    return repository.overview(database, deal, member, party, "manual_upi")


def deal_for_review(database, deal_id):
    buyer_id = database.scalar(select(interest_requests.c.buyer_id).select_from(
        deals.join(conversations).join(interest_requests),
    ).where(deals.c.id == str(deal_id)))
    if buyer_id is None:
        raise HTTPException(404, "Deal not found.")
    return repository.participant_deal(database, buyer_id, str(deal_id), lock=True)


@router.patch("/admin/deals/{deal_id}/upi/{party}/receipt", status_code=204)
def review_receipt(deal_id: UUID, party: Party, form: ReceiptReview, admin: Admin, database: Database):
    deal, member = deal_for_review(database, deal_id)
    row = repository.payment_rows(database, deal.id).get(party)
    if row is None or row.provider != "manual_upi" or row.bank_reference != form.reference:
        raise HTTPException(409, "Refresh the payment records. The submitted bank reference changed.")
    new_status = "PAID" if form.decision == "verify" else "FAILED"
    if row.status == new_status:
        return
    if row.status != "PROCESSING":
        raise HTTPException(409, "This receipt is no longer awaiting verification.")

    values = {"status": new_status}
    if form.decision == "verify":
        values.update(payment_id=f"pay_upi{form.reference}", verified_at=func.clock_timestamp())
    try:
        with database.begin_nested():
            database.execute(update(commission_payments).where(
                commission_payments.c.order_id == row.order_id,
            ).values(**values))
    except IntegrityError as error:
        if getattr(error.orig, "sqlstate", None) != "23505":
            raise
        raise HTTPException(409, "This bank reference has already been verified for a commission.") from error

    if form.decision == "verify":
        outcome = resolution(database, deal.id)
        if outcome and outcome.state == "CANCELLED" and outcome.policy == "FULL":
            enqueue(database, values["payment_id"], row.amount_paise, "FULL")
        repository.try_unlock(database, deal, member, "manual_upi")
    audit(database, admin.id, f"{form.decision}_upi_receipt", row.order_id, form.reason)
    touch_conversation(database, deal.conversation_id)
    database.commit()


@router.patch("/admin/deals/{deal_id}/upi/{party}/refund", status_code=204)
def confirm_refund(deal_id: UUID, party: Party, form: RefundConfirmation, admin: Admin, database: Database):
    deal, _ = deal_for_review(database, deal_id)
    payment = repository.payment_rows(database, deal.id).get(party)
    if payment is None or payment.provider != "manual_upi" or not payment.payment_id:
        raise HTTPException(404, "Manual UPI payment not found.")
    refund = database.execute(select(commission_refunds).where(
        commission_refunds.c.payment_id == payment.payment_id,
    )).mappings().one_or_none()
    if refund is None:
        raise HTTPException(404, "There is no approved refund to record.")
    reference = f"upi_{form.reference}"
    if refund.status == "PROCESSED" and refund.provider_ref == reference:
        return
    if refund.status != "QUEUED" or payment.bank_reference == form.reference:
        raise HTTPException(409, "Use the reference from the outgoing refund for an approved refund still awaiting payment.")
    try:
        with database.begin_nested():
            save_result(database, refund, "PROCESSED", reference)
    except IntegrityError as error:
        if getattr(error.orig, "sqlstate", None) != "23505":
            raise
        raise HTTPException(409, "This bank reference has already been used for a refund.") from error
    audit(database, admin.id, "confirm_upi_refund", refund.id, form.reason)
    touch_conversation(database, deal.conversation_id)
    database.commit()
