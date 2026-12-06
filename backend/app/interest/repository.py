from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import case, func, insert, or_, select, update
from sqlalchemy.dialects.postgresql import insert as insert_pg
from sqlalchemy.engine import Connection

from ..catalog.visibility import owner_active, publicly_available
from ..models import active_deal_listings, conversations, deals, interest_notifications, interest_requests, properties, users
from .schemas import AvailabilityInfo, Conversation, Direction, InterestNotification, InterestRequest, ListingInterest, Page

requests = interest_requests.c
threads = conversations.c
notices = interest_notifications.c
listings = properties.c
open_statuses = ("Pending", "Accepted")


def is_participant(user_id: str):
    return or_(requests.buyer_id == user_id, requests.seller_id == user_id)


def direction(user_id: str):
    return case((requests.buyer_id == user_id, "sent"), else_="received").label("direction")


def request_details(user_id: str):
    return (
        select(
            requests.id, requests.property_id, listings.title.label("property_title"),
            publicly_available.label("property_available"),
            requests.status, direction(user_id), threads.id.label("conversation_id"),
            requests.created_at, requests.updated_at,
        )
        .select_from(interest_requests.join(properties, listings.id == requests.property_id))
        .outerjoin(conversations, threads.request_id == requests.id)
        .where(is_participant(user_id))
    )


def request_by_id(database: Connection, user_id: str, request_id: str) -> InterestRequest:
    row = database.execute(
        request_details(user_id).where(requests.id == request_id)
    ).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "Interest request not found.")
    return InterestRequest(**row)


def list_requests(
    database: Connection, user_id: str, box: Direction, limit: int, offset: int,
) -> Page[InterestRequest]:
    party_column = requests.buyer_id if box == "sent" else requests.seller_id
    rows = database.execute(
        request_details(user_id)
        .where(party_column == user_id)
        .order_by(requests.updated_at.desc(), requests.id.desc())
        .limit(limit + 1).offset(offset)
    ).mappings().all()
    return Page(
        items=[InterestRequest(**row) for row in rows[:limit]],
        next_offset=offset + limit if len(rows) > limit else None,
    )


def property_for_interest(database: Connection, property_id: str, *, lock: bool = False):
    query = select(
        listings.owner_id, listings.status, listings.admin_hidden, owner_active.label("owner_active"),
    ).where(listings.id == property_id)
    return database.execute(query.with_for_update(of=properties) if lock else query).mappings().one_or_none()


def listing_interest(database: Connection, user_id: str, property_id: str) -> ListingInterest:
    listing = property_for_interest(database, property_id)
    row = database.execute(
        request_details(user_id)
        .where(requests.property_id == property_id, requests.buyer_id == user_id)
        .order_by(requests.status.in_(open_statuses).desc(), requests.created_at.desc(), requests.id.desc())
        .limit(1)
    ).mappings().one_or_none()
    latest = InterestRequest(**row) if row is not None else None
    if listing and listing.owner_id == user_id:
        return ListingInterest(can_send=False, reason="own_listing", latest=latest)
    if not listing or listing.status != "Available" or listing.admin_hidden or not listing.owner_active:
        return ListingInterest(can_send=False, reason="unavailable", latest=latest)
    if latest and latest.status in open_statuses:
        return ListingInterest(can_send=False, reason="open_request", latest=latest)
    return ListingInterest(can_send=True, reason=None, latest=latest)


def add_notification(database: Connection, recipient: str, request_id: str, event: str) -> None:
    database.execute(insert(interest_notifications).values(
        id=str(uuid4()), recipient_id=recipient, request_id=request_id, event=event,
    ))


def send(database: Connection, buyer_id: str, property_id: str, submission_key: str) -> InterestRequest:
    listing = property_for_interest(database, property_id, lock=True)
    existing = select(requests.id, requests.property_id).where(
        requests.buyer_id == buyer_id, requests.submission_key == submission_key,
    )
    retry = database.execute(existing).one_or_none()
    if retry:
        if retry.property_id != property_id:
            raise HTTPException(409, "This submission was already used for another listing.")
        return request_by_id(database, buyer_id, retry.id)

    if not listing or listing.status != "Available" or listing.admin_hidden or not listing.owner_active:
        raise HTTPException(409, "This listing is unavailable for interest requests.")
    if listing.owner_id == buyer_id:
        raise HTTPException(403, "You cannot send an interest request for your own listing.")

    request_id = database.execute(
        insert_pg(interest_requests).values(
            id=str(uuid4()), buyer_id=buyer_id, seller_id=listing.owner_id,
            property_id=property_id, submission_key=submission_key, status="Pending",
        ).on_conflict_do_nothing().returning(requests.id)
    ).scalar_one_or_none()
    if request_id is None:
        retry = database.execute(existing).one_or_none()
        if retry and retry.property_id == property_id:
            return request_by_id(database, buyer_id, retry.id)
        raise HTTPException(409, "An interest request for this property is already open.")

    add_notification(database, listing.owner_id, request_id, "Pending")
    response = request_by_id(database, buyer_id, request_id)
    database.commit()
    return response


def respond(database: Connection, user_id: str, request_id: str, status: str) -> InterestRequest:
    # Acquire the listing lock before locking a request. Seller status changes use
    # the same lock order when they close pending requests.
    property_id = database.scalar(select(requests.property_id).where(
        requests.id == request_id, is_participant(user_id),
    ))
    if property_id is None:
        raise HTTPException(404, "Interest request not found.")
    listing = property_for_interest(database, property_id, lock=True)
    request = database.execute(
        select(interest_requests).where(requests.id == request_id).with_for_update()
    ).mappings().one()
    authorized = request.buyer_id if status == "Withdrawn" else request.seller_id
    if user_id != authorized:
        raise HTTPException(403, "Your account cannot take this action.")
    if request.status == status:
        return request_by_id(database, user_id, request_id)
    if request.status != "Pending":
        raise HTTPException(409, "This interest request is no longer pending.")
    if status == "Accepted":
        buyer_active = database.scalar(select(users.c.active).where(users.c.id == request.buyer_id))
        if not listing or listing.status != "Available" or listing.admin_hidden or not listing.owner_active or not buyer_active:
            raise HTTPException(409, "The listing or buyer is no longer available for acceptance.")
        database.execute(insert(conversations).values(id=str(uuid4()), request_id=request_id))

    database.execute(update(interest_requests).where(requests.id == request_id).values(
        status=status, updated_at=func.now(),
    ))
    recipient = request.seller_id if status == "Withdrawn" else request.buyer_id
    add_notification(database, recipient, request_id, status)
    response = request_by_id(database, user_id, request_id)
    database.commit()
    return response


def close_pending_requests(database: Connection, property_id: str) -> None:
    closed = database.execute(
        update(interest_requests)
        .where(requests.property_id == property_id, requests.status == "Pending")
        .values(status="Closed", updated_at=func.now())
        .returning(requests.id, requests.buyer_id)
    ).all()
    if closed:
        database.execute(insert(interest_notifications), [
            {"id": str(uuid4()), "recipient_id": buyer_id, "request_id": request_id, "event": "Closed"}
            for request_id, buyer_id in closed
        ])


def conversation(database: Connection, user_id: str, conversation_id: str) -> Conversation:
    row = database.execute(
        select(
            threads.id, threads.created_at, requests.property_id,
            listings.title.label("property_title"),
            publicly_available.label("property_available"),
            case((requests.buyer_id == user_id, "Seller"), else_="Buyer").label("counterpart"),
        )
        .select_from(conversations.join(interest_requests, threads.request_id == requests.id))
        .join(properties, listings.id == requests.property_id)
        .where(threads.id == conversation_id, is_participant(user_id))
    ).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "Conversation not found.")
    return Conversation(**row)


def notification_query(user_id: str):
    return (
        select(
            notices.id, notices.event, func.coalesce(deals.c.id, active_deal_listings.c.deal_id).label("deal_id"),
            func.coalesce(notices.last_reminded_at, notices.created_at).label("created_at"),
            notices.read_at.is_not(None).label("read"), listings.title.label("property_title"), direction(user_id),
            notices.property_id, listings.district, listings.area, listings.unit, listings.status, notices.reminder_count,
            notices.closed_at.is_not(None).label("closed"), notices.answer, notices.resulting_status,
        )
        .select_from(interest_notifications.outerjoin(interest_requests, notices.request_id == requests.id))
        .join(properties, listings.id == func.coalesce(requests.property_id, notices.property_id))
        .outerjoin(conversations, threads.request_id == requests.id)
        .outerjoin(deals, deals.c.conversation_id == threads.id)
        .outerjoin(active_deal_listings, active_deal_listings.c.property_id == notices.property_id)
        .where(notices.recipient_id == user_id)
    )


def notification_result(row):
    availability = AvailabilityInfo(**row) if row.event == "Availability" else None
    return InterestNotification(**row, availability=availability)


def notification_by_id(database, user_id, notice_id):
    row = database.execute(notification_query(user_id).where(notices.id == notice_id)).mappings().one()
    return notification_result(row)


def list_notifications(database: Connection, user_id: str, limit: int, offset: int) -> Page[InterestNotification]:
    rows = database.execute(notification_query(user_id).order_by(
        func.coalesce(notices.last_reminded_at, notices.created_at).desc(), notices.id.desc(),
    ).limit(limit + 1).offset(offset)).mappings().all()
    return Page(
        items=[notification_result(row) for row in rows[:limit]],
        next_offset=offset + limit if len(rows) > limit else None,
    )


def unread_count(database: Connection, user_id: str) -> int:
    return database.scalar(select(func.count()).select_from(interest_notifications).where(
        notices.recipient_id == user_id, notices.read_at.is_(None),
    )) or 0


def mark_read(database: Connection, user_id: str, notification_id: str | None = None) -> None:
    statement = update(interest_notifications).where(notices.recipient_id == user_id)
    if notification_id:
        statement = statement.where(notices.id == notification_id)
    result = database.execute(statement.values(read_at=func.coalesce(notices.read_at, func.now())))
    if notification_id and not result.rowcount:
        raise HTTPException(404, "Notification not found.")
    database.commit()
