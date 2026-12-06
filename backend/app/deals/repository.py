from decimal import Decimal, ROUND_HALF_UP, localcontext
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, insert, select, update
from sqlalchemy.engine import Connection, RowMapping

from ..area import square_metres
from ..chat.repository import membership, pairs, participates, threads
from ..interest.schemas import Page
from ..models import active_deal_listings, conversations, deal_resolutions, deals, offers, properties, users
from .schemas import Deal, ListingTerms, Negotiation, NewOffer, Offer

proposals = offers.c
agreements = deals.c
listings = properties.c
open_statuses = ("Pending", "Accepted")
term_fields = ("area", "unit", "price_per_unit", "total_value", "square_metres_per_unit", "state", "district")
paisa = Decimal("0.01")
rate = Decimal("0.0005")


def amount(area: Decimal, price_per_unit: Decimal) -> Decimal:
    with localcontext() as context:
        context.prec = 40
        return (area * price_per_unit).quantize(paisa, rounding=ROUND_HALF_UP)


def commission(total: Decimal) -> tuple[Decimal, Decimal]:
    with localcontext() as context:
        context.prec = 40
        each = (total * rate).quantize(paisa, rounding=ROUND_HALF_UP)
        return each, each * 2


def listing(database: Connection, property_id: str, *, lock: bool = False) -> RowMapping:
    query = select(
        listings.id, listings.status, listings.admin_hidden, listings.owner_id, listings.title, listings.state, listings.district,
        listings.area, listings.unit, listings.price_per_unit,
    ).where(listings.id == property_id)
    if lock:
        query = query.with_for_update()
    return database.execute(query).mappings().one()


def is_available(database: Connection, member: RowMapping, land: RowMapping) -> bool:
    if land.admin_hidden or land.status not in ("Available", "Negotiating") or land.owner_id != member.seller_id:
        return False
    if member.request_status == 'Closed' or database.scalar(select(active_deal_listings.c.deal_id).where(
        active_deal_listings.c.property_id == land.id,
    )):
        return False
    return database.scalar(
        select(func.count()).select_from(users).where(
            users.c.id.in_((member.buyer_id, member.seller_id)), users.c.active.is_(True),
        )
    ) == 2


def require_available(database: Connection, member: RowMapping, land: RowMapping) -> None:
    if not is_available(database, member, land):
        raise HTTPException(409, "This property is no longer available for a new agreement.")


def active_offer(database: Connection, conversation_id: str) -> RowMapping | None:
    return database.execute(select(offers).where(
        proposals.conversation_id == conversation_id, proposals.status.in_(open_statuses),
    )).mappings().one_or_none()


def offer_result(row: RowMapping, user_id: str) -> Offer:
    return Offer(**row, mine=row.author_id == user_id)


def negotiation(database: Connection, user_id: str, conversation_id: str, limit: int, offset: int) -> Negotiation:
    member = membership(database, user_id, conversation_id)
    land = listing(database, member.property_id)
    agreement = database.execute(select(deals, deal_resolutions.c.state.label('resolution')).select_from(
        deals.outerjoin(deal_resolutions)
    ).where(
        agreements.conversation_id == conversation_id,
    )).mappings().one_or_none()
    current = active_offer(database, conversation_id)
    rows = database.execute(select(offers).where(
        proposals.conversation_id == conversation_id, proposals.status.not_in(open_statuses),
    ).order_by(proposals.created_at.desc(), proposals.id.desc()).limit(limit + 1).offset(offset)).mappings().all()
    return Negotiation(
        listing=ListingTerms(**land),
        available=agreement is None and is_available(database, member, land),
        active_offer=offer_result(current, user_id) if current else None,
        deal=Deal(**agreement) if agreement else None,
        items=[offer_result(row, user_id) for row in rows[:limit]],
        next_offset=offset + limit if len(rows) > limit else None,
    )


def touch_conversation(database: Connection, conversation_id: str) -> None:
    database.execute(update(conversations).where(threads.id == conversation_id).values(
        negotiation_revision=threads.negotiation_revision + 1, negotiated_at=func.clock_timestamp(),
    ))


def publish_change(database: Connection, conversation_id: str) -> None:
    touch_conversation(database, conversation_id)
    database.commit()


def make_offer(database: Connection, user_id: str, conversation_id: str, form: NewOffer) -> Offer:
    # The conversation lock serializes its offer workflow. The property lock
    # also serializes final confirmation against other threads and listing edits.
    member = membership(database, user_id, conversation_id, lock=True)
    counter_to = str(form.counter_to_id) if form.counter_to_id else None
    existing = database.execute(select(offers).where(
        proposals.conversation_id == conversation_id, proposals.author_id == user_id,
        proposals.submission_key == str(form.submission_key),
    )).mappings().one_or_none()
    if existing:
        if (existing.area, existing.unit, existing.price_per_unit, existing.counter_to_id) != (
            form.area, form.unit, form.price_per_unit, counter_to,
        ):
            raise HTTPException(409, "This submission key belongs to a different offer.")
        return offer_result(existing, user_id)

    land = listing(database, member.property_id, lock=True)
    require_available(database, member, land)
    current = active_offer(database, conversation_id)
    if counter_to:
        if not current or current.id != counter_to or current.status != "Pending":
            raise HTTPException(409, "This offer is no longer open for a counteroffer.")
        if current.author_id == user_id:
            raise HTTPException(403, "You can counter only an offer from the other participant.")
    elif current:
        raise HTTPException(409, "Respond to the current offer before making a new one.")

    sqm = square_metres.get(form.unit)
    if sqm is None and form.unit != land.unit:
        raise HTTPException(422, "Katha and Bigha can be used only when they match the listing unit.")
    total = amount(form.area, form.price_per_unit)
    if total <= 0:
        raise HTTPException(422, "The offer must be worth at least one paisa.")

    if counter_to:
        database.execute(update(offers).where(proposals.id == counter_to).values(status="Countered"))
    row = database.execute(insert(offers).values(
        id=str(uuid4()), conversation_id=conversation_id, author_id=user_id,
        submission_key=str(form.submission_key), counter_to_id=counter_to, status="Pending",
        area=form.area, unit=form.unit, price_per_unit=form.price_per_unit, total_value=total,
        square_metres_per_unit=sqm, state=land.state, district=land.district,
    ).returning(*offers.c)).mappings().one()
    publish_change(database, conversation_id)
    return offer_result(row, user_id)


def get_offer(database: Connection, conversation_id: str, offer_id: str) -> RowMapping:
    row = database.execute(select(offers).where(
        proposals.id == offer_id, proposals.conversation_id == conversation_id,
    )).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "Offer not found.")
    return row


def confirm(
    database: Connection, user_id: str, conversation_id: str, member: RowMapping, offer: RowMapping,
) -> Offer:
    buyer = user_id == member.buyer_id
    my_confirmation = "buyer_confirmed_at" if buyer else "seller_confirmed_at"
    other_confirmation = "seller_confirmed_at" if buyer else "buyer_confirmed_at"
    if offer.status not in ("Accepted", "Confirmed"):
        raise HTTPException(409, "Only the accepted offer can be confirmed.")
    if offer[my_confirmation]:
        return offer_result(offer, user_id)
    land = listing(database, member.property_id, lock=True)
    require_available(database, member, land)
    now = database.scalar(select(func.clock_timestamp()))
    final = offer[other_confirmation] is not None
    row = database.execute(update(offers).where(proposals.id == offer.id).values(
        {my_confirmation: now, "status": "Confirmed" if final else "Accepted"},
    ).returning(*offers.c)).mappings().one()
    if final:
        each, combined = commission(row.total_value)
        deal_id = str(uuid4())
        database.execute(insert(deals).values(
            id=deal_id, offer_id=row.id, conversation_id=conversation_id, property_id=land.id,
            property_title=land.title, commission_per_party=each, combined_commission=combined,
            buyer_confirmed_at=row.buyer_confirmed_at, seller_confirmed_at=row.seller_confirmed_at, confirmed_at=now,
            **{name: row[name] for name in term_fields},
        ))
        database.execute(insert(active_deal_listings).values(property_id=land.id, deal_id=deal_id))
    publish_change(database, conversation_id)
    return offer_result(row, user_id)


def respond(database: Connection, user_id: str, conversation_id: str, offer_id: str, action: str) -> Offer:
    member = membership(database, user_id, conversation_id, lock=True)
    offer = get_offer(database, conversation_id, offer_id)
    if action == "confirm":
        return confirm(database, user_id, conversation_id, member, offer)
    if (offer.author_id == user_id) != (action == "withdraw"):
        raise HTTPException(403, "Your account cannot take this action on this offer.")
    target = {"accept": "Accepted", "reject": "Rejected", "withdraw": "Withdrawn"}[action]
    if offer.status == target or (action == "accept" and offer.status == "Confirmed"):
        return offer_result(offer, user_id)
    if offer.status not in open_statuses:
        raise HTTPException(409, "This offer is no longer open.")
    if action == "accept":
        require_available(database, member, listing(database, member.property_id, lock=True))
    result = database.execute(update(offers).where(proposals.id == offer_id).values(
        status=target,
    ).returning(*offers.c)).mappings().one()
    publish_change(database, conversation_id)
    return offer_result(result, user_id)


def member_deals(user_id: str):
    return select(deals, deal_resolutions.c.state.label('resolution')).select_from(
        pairs.join(deals, agreements.conversation_id == threads.id).outerjoin(deal_resolutions)
    ).where(
        participates(user_id),
    )


def list_deals(database: Connection, user_id: str, limit: int, offset: int) -> Page[Deal]:
    rows = database.execute(member_deals(user_id).order_by(
        agreements.confirmed_at.desc(), agreements.id.desc(),
    ).limit(limit + 1).offset(offset)).mappings().all()
    return Page(items=[Deal(**row) for row in rows[:limit]], next_offset=offset + limit if len(rows) > limit else None)


def get_deal(database: Connection, user_id: str, deal_id: str) -> Deal:
    row = database.execute(member_deals(user_id).where(agreements.id == deal_id)).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "Deal not found.")
    return Deal(**row)
