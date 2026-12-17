import json
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import func, insert, select, update
from sqlalchemy.engine import Connection, RowMapping

from ..chat.repository import membership
from ..deals.repository import listing, member_deals, touch_conversation
from ..interest.repository import close_pending_requests
from ..models import commission_payments, contact_unlocks, deals, private_locations, properties, users
from ..availability.state import record_change
from ..refunds.ledger import enqueue, resolution
from .gateway import ProviderPayment, Razorpay
from .schemas import DealContact, Party, PaymentOverview, Provider

payments = commission_payments.c
unlocks = contact_unlocks.c
refunded = ("REFUNDED", "PARTIALLY_REFUNDED")


def participant_deal(database: Connection, user_id: str, deal_id: str, *, lock: bool = False) -> tuple[RowMapping, RowMapping]:
    deal = database.execute(member_deals(user_id).where(deals.c.id == deal_id)).mappings().one_or_none()
    if deal is None:
        raise HTTPException(404, "Deal not found.")
    return deal, membership(database, user_id, deal.conversation_id, lock=lock)


def party_for(member: RowMapping, user_id: str) -> Party:
    return "buyer" if member.buyer_id == user_id else "seller"


def payment_rows(database: Connection, deal_id: str) -> dict[str, RowMapping]:
    rows = database.execute(select(commission_payments).where(payments.deal_id == deal_id)).mappings()
    return {row.party: row for row in rows}


def unlocked_at(database: Connection, deal_id: str, provider: Provider):
    return database.scalar(select(unlocks.unlocked_at).where(
        unlocks.deal_id == deal_id, unlocks.provider == provider,
    ))


def active_participants(database: Connection, member: RowMapping, *, lock: bool = False) -> list[RowMapping]:
    query = select(users.c.id, users.c.name, users.c.mobile, users.c.email).where(
        users.c.id.in_((member.buyer_id, member.seller_id)),
        users.c.active.is_(True), users.c.name != "", users.c.state != "", users.c.district != "",
    ).order_by(users.c.id)
    return list(database.execute(query.with_for_update(read=True) if lock else query).mappings())


def available_listing(land: RowMapping, member: RowMapping) -> bool:
    return not land.admin_hidden and land.status in ("Available", "Negotiating") and land.owner_id == member.seller_id


def amount_paise(deal: RowMapping) -> int:
    return int(deal.commission_per_party * 100)


def checkout_blocker(
    database: Connection, deal: RowMapping, member: RowMapping, provider: Provider,
    rows: dict[str, RowMapping], *, lock: bool = False,
) -> str | None:
    if resolution(database, deal.id):
        return "Checkout is closed for this deal."
    value = amount_paise(deal)
    if value < 100:
        return "This deal’s commission is below the ₹1 checkout minimum per person."
    if provider == "disabled":
        return "Commission payments are unavailable right now."
    if any(row.provider != provider for row in rows.values()):
        return "This deal uses a different payment provider."
    if value > 2**53 - 1:
        return "This commission exceeds the checkout amount limit."
    land = listing(database, deal.property_id, lock=lock)
    if not available_listing(land, member) or len(active_participants(database, member)) != 2:
        return "This deal is unavailable for further payments."
    return None


def overview(
    database: Connection, deal: RowMapping, member: RowMapping, party: Party, provider: Provider,
    *, checkout_paused: bool = False,
) -> PaymentOverview:
    rows = payment_rows(database, deal.id)
    decision = resolution(database, deal.id)
    open_since = unlocked_at(database, deal.id, provider) if not decision or decision.state != 'CANCELLED' else None
    all_paid = len(rows) == 2 and all(row.status == "PAID" and row.provider == provider for row in rows.values())
    own = rows.get(party)
    own_status = own.status if own else "UNPAID"
    blocker = 'Checkout is closed for this deal.' if decision and decision.state == 'CANCELLED' else None
    if blocker is None and not open_since and own_status not in refunded:
        blocker = "Propown commission checkout is paused." if checkout_paused else checkout_blocker(
            database, deal, member, provider, rows,
        )
    submitted_upi = bool(own and own.provider == "manual_upi" and own_status == "PROCESSING" and own.bank_reference)
    return PaymentOverview(
        provider=provider, party=party,
        buyer_status=rows["buyer"].status if "buyer" in rows else "UNPAID",
        seller_status=rows["seller"].status if "seller" in rows else "UNPAID",
        can_checkout=not open_since and own_status in ("UNPAID", "PROCESSING", "FAILED")
        and blocker is None and not submitted_upi,
        can_refresh=provider in ("razorpay_test", "razorpay_live") and own is not None
        and own.provider == provider and own_status not in refunded and not open_since,
        checkout_message=blocker, unlocked_at=open_since if all_paid else None,
        own_bank_reference=own.bank_reference if own and own.provider == "manual_upi" else None,
        can_submit_upi_reference=provider == "manual_upi" and own is not None
        and own.provider == provider and (own_status == "FAILED" or (own_status == "PROCESSING" and not own.bank_reference)),
        has_simulated_payments=any(row.provider == "local_test" for row in rows.values()),
    )


def ensure_order(
    database: Connection, deal: RowMapping, member: RowMapping, party: Party, provider: Provider,
    gateway: Razorpay | None = None,
) -> RowMapping:
    rows = payment_rows(database, deal.id)
    existing = rows.get(party)
    if existing and existing.status in ("PAID", *refunded):
        raise HTTPException(409, "This commission has already been processed.")
    blocker = checkout_blocker(database, deal, member, provider, rows, lock=True)
    if blocker:
        raise HTTPException(409, blocker)
    if existing:
        return existing

    amount = amount_paise(deal)
    receipt = f"pp{UUID(deal.id).hex}{party[0]}"
    order_id = gateway.order(receipt, amount).id if gateway else f"order_{'upi' if provider == 'manual_upi' else 'local'}{uuid4().hex}"
    row = database.execute(insert(commission_payments).values(
        deal_id=deal.id, party=party, provider=provider, status="PROCESSING",
        order_id=order_id, amount_paise=amount,
    ).returning(*commission_payments.c)).mappings().one()
    touch_conversation(database, deal.conversation_id)
    return row


def matches_order(row: RowMapping, payment: ProviderPayment) -> bool:
    return payment.order_id == row.order_id and payment.amount == row.amount_paise and payment.currency == "INR"


def trusted_status(payment: ProviderPayment) -> str:
    if payment.amount_refunded >= payment.amount:
        return "REFUNDED"
    if payment.amount_refunded:
        return "PARTIALLY_REFUNDED"
    if payment.status == "captured" and payment.captured:
        return "PAID"
    return "FAILED" if payment.status == "failed" else "PROCESSING"


def record_payment(
    database: Connection, deal: RowMapping, row: RowMapping, payment: ProviderPayment,
) -> None:
    if not matches_order(row, payment):
        raise HTTPException(422, "The gateway payment does not match the commission order.")
    status = trusted_status(payment)
    if row.status in ("PAID", *refunded) and (
        row.payment_id != payment.id or status in ("PROCESSING", "FAILED")
    ):
        return
    if row.status == "REFUNDED" or (row.status == "PARTIALLY_REFUNDED" and status != "REFUNDED"):
        return
    if status == row.status:
        return
    values = {"status": status}
    if status in ("PAID", *refunded):
        values["payment_id"] = payment.id
    if status == "PAID":
        values["verified_at"] = func.clock_timestamp()
    database.execute(update(commission_payments).where(payments.order_id == row.order_id).values(**values))
    if status == 'PAID':
        decision = resolution(database, deal.id)
        if decision and decision.state == 'CANCELLED' and decision.policy == 'FULL':
            enqueue(database, payment.id, row.amount_paise, 'FULL')
    touch_conversation(database, deal.conversation_id)


def reconcile_order(database: Connection, deal: RowMapping, row: RowMapping, gateway: Razorpay):
    if row.payment_id:
        record_payment(database, deal, row, gateway.payment(row.payment_id))
        return
    candidates = [item for item in gateway.payments(row.order_id) if matches_order(row, item)]
    if candidates:
        priority = {'PAID': 3, 'REFUNDED': 2, 'PARTIALLY_REFUNDED': 2, 'PROCESSING': 1, 'FAILED': 0}
        record_payment(database, deal, row, max(candidates, key=lambda item: priority[trusted_status(item)]))


def try_unlock(
    database: Connection, deal: RowMapping, member: RowMapping, provider: Provider, gateway: Razorpay | None = None,
) -> None:
    if resolution(database, deal.id) or unlocked_at(database, deal.id, provider):
        return
    rows = payment_rows(database, deal.id)
    if len(rows) != 2 or any(
        row.status != "PAID" or row.provider != provider or row.amount_paise != amount_paise(deal)
        for row in rows.values()
    ):
        return
    land = listing(database, deal.property_id, lock=True)
    if not available_listing(land, member) or len(active_participants(database, member, lock=True)) != 2:
        return
    if gateway:
        # Recheck both captures before granting access in case a payment changed
        # since its first callback was recorded.
        for row in rows.values():
            payment = gateway.payment(row.payment_id)
            if not matches_order(row, payment) or trusted_status(payment) != "PAID":
                if matches_order(row, payment):
                    record_payment(database, deal, row, payment)
                return
    database.execute(insert(contact_unlocks).values(deal_id=deal.id, provider=provider))
    database.execute(update(properties).where(properties.c.id == land.id).values(status="Reserved"))
    record_change(database, land.id, land.status, "Reserved", "contacts_authorized")
    close_pending_requests(database, land.id)
    touch_conversation(database, deal.conversation_id)


def contact(
    database: Connection, deal: RowMapping, member: RowMapping, party: Party, provider: Provider,
) -> DealContact:
    decision = resolution(database, deal.id)
    if decision and decision.state == 'CANCELLED':
        raise HTTPException(403, 'Contact details are locked.')
    authorized = unlocked_at(database, deal.id, provider)
    rows = payment_rows(database, deal.id) if authorized else {}
    paid = len(rows) == 2 and all(row.status == "PAID" and row.provider == provider for row in rows.values())
    participants = active_participants(database, member) if paid else []
    if len(participants) != 2:
        raise HTTPException(403, "Contact details are locked.")
    other_role: Party = "seller" if party == "buyer" else "buyer"
    other_id = member.seller_id if other_role == "seller" else member.buyer_id
    peer = next(person for person in participants if person.id == other_id)
    locations = private_locations.c
    location = database.execute(select(
        func.ST_Y(locations.exact_location).label("latitude"),
        func.ST_X(locations.exact_location).label("longitude"),
        func.ST_AsGeoJSON(locations.boundary).label("boundary_json"),
    ).where(locations.property_id == deal.property_id)).mappings().one_or_none()
    return DealContact(
        name=peer.name, mobile=peer.mobile, email=None if peer.mobile else peer.email,
        role=other_role, unlocked_at=authorized,
        exact_location=(location.latitude, location.longitude) if location else None,
        boundary=json.loads(location.boundary_json) if location and location.boundary_json else None,
    )
