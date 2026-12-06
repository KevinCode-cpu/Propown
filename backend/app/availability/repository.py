from datetime import timedelta
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import and_, case, func, insert, or_, select, update
from sqlalchemy.engine import Connection

from ..config import Settings
from ..interest.repository import close_pending_requests, notification_by_id
from ..models import active_deal_listings, contact_unlocks, interest_notifications, properties, property_status_history
from ..seller.repository import india_today, owned_listing
from .state import notices, record_change, tracked

land = properties.c


def open_notice(database, property_id):
    return database.execute(select(interest_notifications).where(
        notices.property_id == property_id, notices.event == "Availability", notices.closed_at.is_(None),
    )).mappings().one_or_none()


def new_notice(database, property_id, owner_id, now):
    return database.scalar(insert(interest_notifications).values(
        id=str(uuid4()), recipient_id=owner_id, property_id=property_id, event="Availability",
        created_at=now, last_reminded_at=now, reminder_count=1,
    ).returning(notices.id))


def check_now(database, owner_id, property_id):
    row = owned_listing(database, owner_id, property_id, lock=True)
    if row.status not in tracked:
        raise HTTPException(409, "Availability checks are closed for this listing.")
    current = open_notice(database, property_id)
    notice_id = current.id if current else new_notice(database, property_id, owner_id, func.clock_timestamp())
    result = notification_by_id(database, owner_id, notice_id)
    database.commit()
    return result


def respond(database, owner_id, notice_id, answer):
    target = database.scalar(select(notices.property_id).where(
        notices.id == notice_id, notices.recipient_id == owner_id, notices.event == "Availability",
    ))
    if not target:
        raise HTTPException(404, "Availability check not found.")
    listing = owned_listing(database, owner_id, target, lock=True)
    notice = database.execute(select(interest_notifications).where(notices.id == notice_id)).mappings().one()
    if notice.closed_at:
        if notice.answer == answer:
            return notification_by_id(database, owner_id, notice_id)
        raise HTTPException(409, "This availability check has closed. Open the latest check for this listing.")
    if listing.status not in tracked:
        raise HTTPException(409, "This listing is no longer eligible for this check.")

    binding = database.execute(select(active_deal_listings.c.deal_id, contact_unlocks.c.unlocked_at).select_from(
        active_deal_listings.outerjoin(contact_unlocks, contact_unlocks.c.deal_id == active_deal_listings.c.deal_id),
    ).where(active_deal_listings.c.property_id == target)).one_or_none()
    if answer == "sold":
        status = "Sold"
    elif answer == "in_progress":
        status = "Negotiating" if binding and not binding.unlocked_at and listing.status != "Reserved" else "Reserved"
    elif binding and (binding.unlocked_at or listing.status == "Reserved"):
        status = "Reserved"
    else:
        status = "Available"

    database.execute(update(interest_notifications).where(notices.id == notice_id).values(
        answer=answer, resulting_status=status, closed_at=func.clock_timestamp(),
        read_at=func.coalesce(notices.read_at, func.clock_timestamp()),
    ))
    values = {"status": status}
    if answer == "available":
        values["confirmed"] = india_today()
    database.execute(update(properties).where(land.id == target).values(**values))
    if status == "Sold" or (status in ("Reserved", "Negotiating") and listing.status == "Available"):
        close_pending_requests(database, target)
    record_change(database, target, listing.status, status, "answer_" + answer, owner_id)
    result = notification_by_id(database, owner_id, notice_id)
    database.commit()
    return result


def process_due(database: Connection, settings: Settings, *, batch_size: int = 100) -> int:
    now = database.scalar(select(func.clock_timestamp()))
    regular = now - timedelta(days=settings.availability_active_days)
    reserved = now - timedelta(days=settings.availability_reserved_days)
    repeat = now - timedelta(days=settings.availability_repeat_days)
    stale = now - timedelta(days=settings.availability_grace_days)
    # Lock the property before its notice. Seller edits, payments and refund releases use that same order.
    open_join = and_(notices.property_id == land.id, notices.event == "Availability", notices.closed_at.is_(None))
    first_due = land.availability_checked_at <= case((land.status == "Available", regular), else_=reserved)
    due = select(land.id, land.owner_id, land.status, notices.id.label("notice_id"), notices.created_at,
                 notices.last_reminded_at).select_from(properties.outerjoin(interest_notifications, open_join)).where(
        land.owner_id.is_not(None), land.status.in_(tracked),
        or_(and_(notices.id.is_(None), first_due), notices.last_reminded_at <= repeat,
            and_(land.status == "Available", notices.created_at <= stale)),
    )
    ids = database.scalars(due.with_only_columns(land.id).order_by(
        func.coalesce(notices.last_reminded_at, land.availability_checked_at), land.id,
    ).limit(batch_size).with_for_update(of=properties, skip_locked=True)).all()
    if not ids:
        return 0
    # A seller may have answered as we selected candidates. Re-read the joined notice under the property lock.
    for row in database.execute(due.where(land.id.in_(ids))).mappings().all():
        if not row.notice_id:
            new_notice(database, row.id, row.owner_id, now)
            continue
        overdue = row.status == "Available" and row.created_at <= stale
        if overdue:
            database.execute(update(properties).where(land.id == row.id).values(status="Awaiting Confirmation"))
            record_change(database, row.id, row.status, "Awaiting Confirmation", "reminder_overdue")
        if overdue or row.last_reminded_at <= repeat:
            database.execute(update(interest_notifications).where(notices.id == row.notice_id).values(
                last_reminded_at=now, reminder_count=notices.reminder_count + 1, read_at=None,
            ))
    database.commit()
    return len(ids)


def history(database, owner_id, property_id, limit, offset):
    owned_listing(database, owner_id, property_id)
    log = property_status_history.c
    return database.execute(select(log.previous_status, log.status, log.reason, log.happened_at).where(
        log.property_id == property_id,
    ).order_by(log.id.desc()).offset(offset).limit(limit)).mappings().all()
