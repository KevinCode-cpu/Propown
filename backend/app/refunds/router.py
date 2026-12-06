from datetime import datetime, timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.dialects.postgresql import insert as insert_pg

from ..availability.state import record_change
from ..accounts.router import CompletedAccount, Database, private_response
from ..deals.repository import listing, touch_conversation
from ..interest.repository import add_notification
from ..models import (
    active_deal_listings, commission_refunds, contact_unlocks, deal_resolutions,
    interest_requests, properties, refund_tickets,
)
from ..payments import repository as payments
from ..payments.gateway import Razorpay, payment_provider
from ..payments.router import PaymentSettings
from ..payments.schemas import Party, Provider
from .ledger import enqueue, resolution
from .worker import process_due

router = APIRouter(tags=["Deal refunds"], dependencies=[Depends(private_response)])
Action = Literal["cancel", "ticket", "review"]


class RequestRefund(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Action


class RefundRecord(BaseModel):
    original_paise: int
    deduction_paise: int
    amount_paise: int
    status: Literal["QUEUED", "PENDING", "PROCESSED", "FAILED", "REVIEW"]
    provider_ref: str | None


class RefundOverview(BaseModel):
    state: Literal["OPEN", "AWAITING_OTHER_PARTY", "REVIEW", "CANCELLED"]
    provider: Provider
    party: Party
    tickets: list[Party]
    policy: Literal["FULL", "MUTUAL", "REVIEW"]
    action: Action | None
    deadline: datetime | None
    own_refund: RefundRecord | None


def overview(database, settings, deal, party):
    decision = resolution(database, deal.id)
    rows = payments.payment_rows(database, deal.id)
    unlock = database.execute(select(contact_unlocks).where(contact_unlocks.c.deal_id == deal.id)).mappings().one_or_none()
    tickets = list(database.scalars(select(refund_tickets.c.party).where(
        refund_tickets.c.deal_id == deal.id,
    ).order_by(refund_tickets.c.party)))
    state = decision.state if decision else "OPEN"
    if decision and state != 'AWAITING_OTHER_PARTY':
        policy = decision.policy
    elif any(row.status in payments.refunded for row in rows.values()) or (
        not unlock and sum(row.status == "PAID" for row in rows.values()) == 2
    ):
        policy = "REVIEW"
    else:
        policy = "MUTUAL" if unlock else "FULL"

    deadline = None
    if unlock and settings.refund_deadline_days:
        deadline = unlock.unlocked_at + timedelta(days=settings.refund_deadline_days)
    action = {"FULL": "cancel", "MUTUAL": "ticket", "REVIEW": "review"}[policy]
    provider = payment_provider(settings)
    if state in ("REVIEW", "CANCELLED") or party in tickets or any(row.provider != provider for row in rows.values()):
        action = None
    elif deadline and database.scalar(select(func.clock_timestamp())) > deadline:
        action = "review"

    refund = None
    if party in rows and rows[party].payment_id:
        refund = database.execute(select(commission_refunds).where(
            commission_refunds.c.payment_id == rows[party].payment_id,
        )).mappings().one_or_none()
    return RefundOverview(party=party, tickets=tickets, policy=policy, state=state,
                          provider=provider, action=action, deadline=deadline,
                          own_refund=RefundRecord(**refund) if refund else None)


@router.get("/deals/{deal_id}/refunds")
def refund_status(deal_id: UUID, account: CompletedAccount, database: Database, settings: PaymentSettings) -> RefundOverview:
    deal, member = payments.participant_deal(database, account.id, str(deal_id))
    return overview(database, settings, deal, payments.party_for(member, account.id))


@router.post("/deals/{deal_id}/refunds")
def submit(deal_id: UUID, form: RequestRefund, account: CompletedAccount, database: Database,
           settings: PaymentSettings) -> RefundOverview:
    deal, member = payments.participant_deal(database, account.id, str(deal_id), lock=True)
    party = payments.party_for(member, account.id)
    current = overview(database, settings, deal, party)
    if party in current.tickets or current.state in ("CANCELLED", "REVIEW"):
        return current
    if current.action is None:
        raise HTTPException(409, "Use the payment provider associated with this deal.")
    if current.provider in ("razorpay_test", "razorpay_live"):
        gateway = Razorpay(settings)
        for payment in payments.payment_rows(database, deal.id).values():
            payments.reconcile_order(database, deal, payment, gateway)
        current = overview(database, settings, deal, party)
    if form.action != current.action:
        database.commit()
        raise HTTPException(409, "The payment or ticket status changed. Review the updated refund terms.")

    database.execute(insert(refund_tickets).values(deal_id=deal.id, party=party))
    other = member.seller_id if party == "buyer" else member.buyer_id
    policy = current.policy
    if form.action == "review":
        state, policy, event = "REVIEW", "REVIEW", "RefundReview"
    elif form.action == "ticket" and not current.tickets:
        state, event = "AWAITING_OTHER_PARTY", "RefundTicket"
    else:
        state, event = "CANCELLED", "DealClosed"
        land = listing(database, deal.property_id, lock=True)
        for row in payments.payment_rows(database, deal.id).values():
            if row.status == "PAID":
                enqueue(database, row.payment_id, row.amount_paise, policy)
        database.execute(delete(active_deal_listings).where(active_deal_listings.c.deal_id == deal.id))
        database.execute(update(interest_requests).where(interest_requests.c.id == member.request_id).values(
            status="Closed", updated_at=func.clock_timestamp(),
        ))
        if land.status == "Negotiating" and policy == "FULL":
            database.execute(update(properties).where(properties.c.id == land.id).values(status="Available"))
            record_change(database, land.id, land.status, "Available", "deal_cancelled")
        if land.status == "Reserved" and policy == "MUTUAL":
            database.execute(update(properties).where(properties.c.id == land.id).values(status="Inactive"))
            record_change(database, land.id, land.status, "Inactive", "deal_cancelled")
    statement = insert_pg(deal_resolutions).values(deal_id=deal.id, state=state, policy=policy)
    database.execute(statement.on_conflict_do_update(index_elements=["deal_id"], set_={
        "state": state, "policy": policy, "updated_at": func.clock_timestamp(),
    }))
    add_notification(database, other, member.request_id, event)
    touch_conversation(database, deal.conversation_id)
    database.commit()
    if current.provider == "local_test":
        process_due(database, settings, deal.id)
    return overview(database, settings, deal, party)
