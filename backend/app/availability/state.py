from sqlalchemy import func, insert, update
from sqlalchemy.engine import Connection

from ..models import interest_notifications, properties, property_status_history

tracked = ("Available", "Negotiating", "Reserved", "Awaiting Confirmation")
notices = interest_notifications.c


def record_change(database: Connection, property_id: str, previous: str | None, status: str,
                  reason: str, actor_id: str | None = None):
    """Call inside the listing mutation transaction while holding the property lock."""
    database.execute(insert(property_status_history).values(
        property_id=property_id, previous_status=previous, status=status, reason=reason, actor_id=actor_id,
    ))
    if reason == "reminder_overdue":
        return
    database.execute(update(properties).where(properties.c.id == property_id).values(
        availability_checked_at=func.clock_timestamp(),
    ))
    database.execute(update(interest_notifications).where(
        notices.property_id == property_id, notices.event == "Availability", notices.closed_at.is_(None),
    ).values(closed_at=func.clock_timestamp(), read_at=func.coalesce(notices.read_at, func.clock_timestamp())))
