from sqlalchemy import String, cast, func, or_, select

from ..catalog.visibility import publicly_available
from ..models import (
    admin_audit_logs, commission_payments, commission_refunds, contact_unlocks, deal_disputes,
    deal_resolutions, deals, interest_notifications, moderation_events, private_locations,
    properties, refund_tickets, reports, user_roles, users,
)
from .cases import open_cases

land = properties.c
payment = commission_payments.c
refund = commission_refunds.c
agreement = deals.c
resolution = deal_resolutions.c
notification = interest_notifications.c
case_queue = {"reports": reports, "disputes": deal_disputes}


def overview(database):
    return {
        "registered_users": database.scalar(select(func.count()).select_from(users)),
        "public_listings": database.scalar(select(func.count()).select_from(properties).where(publicly_available)),
        "reserved_listings": database.scalar(select(func.count()).select_from(properties).where(land.status == "Reserved")),
        "sold_listings": database.scalar(select(func.count()).select_from(properties).where(land.status == "Sold")),
        "confirmed_deals": database.scalar(select(func.count()).select_from(deals)),
        "pending_reports": database.scalar(select(func.count()).select_from(reports).where(reports.c.state.in_(open_cases))),
        "open_disputes": database.scalar(select(func.count()).select_from(deal_disputes).where(deal_disputes.c.state.in_(open_cases))),
        "finance": [dict(row) for row in database.execute(
            select(payment.provider,
                   cast(func.coalesce(func.sum(payment.amount_paise).filter(
                       payment.status.in_(("PAID", "PARTIALLY_REFUNDED", "REFUNDED")),
                   ), 0), String).label("gross_paise"),
                   cast(func.coalesce(func.sum(refund.amount_paise).filter(refund.status == "PROCESSED"), 0), String).label("refunded_paise"),
                   cast(func.coalesce(func.sum(refund.deduction_paise).filter(refund.status == "PROCESSED"), 0), String).label("deductions_paise"))
            .select_from(commission_payments.outerjoin(commission_refunds, refund.payment_id == payment.payment_id))
            .group_by(payment.provider).order_by(payment.provider)
        ).mappings()],
    }


def user_query():
    account = users.c
    admin = select(user_roles.c.user_id).where(
        user_roles.c.user_id == account.id, user_roles.c.role == "admin",
    ).exists().label("is_admin")
    return select(account.id, account.name, account.state, account.district, account.active, account.registered_at, admin)


def listing_query():
    return select(land.id, land.title, land.owner_id, land.state, land.district, land.area, land.unit,
                  land.status, land.admin_hidden, land.published)


def payment_query():
    return select(
        payment.deal_id, payment.party, payment.provider, payment.status, payment.order_id,
        payment.payment_id, payment.bank_reference, payment.amount_paise, payment.verified_at,
        refund.status.label("refund_status"), refund.amount_paise.label("refund_paise"),
        refund.deduction_paise, refund.provider_ref, refund.updated_at.label("refund_updated_at"),
    ).select_from(commission_payments.outerjoin(commission_refunds, refund.payment_id == payment.payment_id))


def deals_query():
    return select(
        agreement.id, agreement.property_id, agreement.property_title, agreement.confirmed_at,
        cast(agreement.total_value, String).label("total_value"),
        cast(agreement.commission_per_party, String).label("commission_per_party"),
        resolution.state.label("resolution"), resolution.policy.label("refund_policy"),
        contact_unlocks.c.unlocked_at,
    ).select_from(deals.outerjoin(deal_resolutions).outerjoin(contact_unlocks))


def list_rows(database, section, limit, offset, search, state):
    if section == "users":
        account = users.c
        query = user_query()
        fields = (account.name, account.id)
        ordering = (account.registered_at.desc(), account.id)
        if state in ("active", "suspended"):
            query = query.where(account.active.is_(state == "active"))
    elif section == "listings":
        query = listing_query()
        fields = (land.title, land.id, land.district)
        ordering = (land.published.desc(), land.id)
        if state == "hidden":
            query = query.where(land.admin_hidden.is_(True))
        elif state:
            query = query.where(land.status == state)
    elif section in case_queue:
        table = case_queue[section]
        query = select(table)
        fields = (table.c.id, table.c.reporter_id)
        ordering = (table.c.created_at.desc(), table.c.id)
        if state == "open":
            query = query.where(table.c.state.in_(open_cases))
        elif state:
            query = query.where(table.c.state == state)
    elif section == "moderation":
        events = moderation_events.c
        query = select(events.id, events.event, events.sender_id, events.conversation_id, events.created_at)
        fields = (events.sender_id, events.conversation_id)
        ordering = (events.id.desc(),)
    elif section == "deals":
        query = deals_query()
        fields = (agreement.id, agreement.property_title)
        ordering = (agreement.confirmed_at.desc(), agreement.id)
        if state:
            query = query.where(func.coalesce(resolution.state, "OPEN") == state)
    elif section == "payments":
        query = payment_query()
        fields = (payment.deal_id, payment.order_id, payment.payment_id, payment.bank_reference, refund.provider_ref)
        ordering = (refund.updated_at.desc().nulls_last(), payment.verified_at.desc().nulls_last(), payment.order_id)
        if state == "refund_attention":
            query = query.where(refund.status.in_(("QUEUED", "PENDING", "FAILED", "REVIEW")))
        elif state == "upi_review":
            query = query.where(payment.provider == "manual_upi", payment.status == "PROCESSING",
                                payment.bank_reference.is_not(None))
        elif state:
            query = query.where(payment.provider == state)
    elif section == "notifications":
        query = select(
            notification.event, notification.id, notification.recipient_id, notification.property_id,
            notification.request_id, func.coalesce(notification.last_reminded_at, notification.created_at).label("activity_at"),
            notification.read_at, notification.reminder_count, notification.answer,
            notification.resulting_status, notification.closed_at,
        )
        fields = (notification.recipient_id, notification.property_id, notification.request_id)
        ordering = (func.coalesce(notification.last_reminded_at, notification.created_at).desc(), notification.id)
        if state == "unread":
            query = query.where(notification.read_at.is_(None))
    else:
        log = admin_audit_logs.c
        query = select(admin_audit_logs)
        fields = (log.target_id, log.actor_id, log.action)
        ordering = (log.id.desc(),)
    if search:
        query = query.where(or_(*(func.lower(column).contains(search.lower(), autoescape=True) for column in fields)))
    rows = database.execute(query.order_by(*ordering).offset(offset).limit(limit + 1)).mappings().all()
    return {"items": [dict(row) for row in rows[:limit]], "next_offset": offset + limit if len(rows) > limit else None}


def duplicate_candidates(database, property_id):
    source = private_locations.alias("source")
    candidate = private_locations.alias("candidate")
    a, b = source.c.boundary, candidate.c.boundary
    overlap = (func.ST_Area(func.ST_Intersection(a, b)) /
               func.nullif(func.ST_Area(func.ST_Union(a, b)), 0)).label("overlap")
    # Preselect intersecting indexed boundaries before calculating the overlap ratio.
    candidates = select(land.id, land.title, land.district, land.status, overlap).select_from(
        source.join(candidate, candidate.c.boundary.op("&&")(source.c.boundary))
        .join(properties, land.id == candidate.c.property_id),
    ).where(
        source.c.property_id == property_id, candidate.c.property_id != property_id,
        candidate.c.boundary.is_not(None), land.status.in_(("Available", "Negotiating", "Reserved", "Awaiting Confirmation", "Inactive")),
        func.ST_Intersects(a, b),
    ).subquery()
    rows = database.execute(select(candidates).where(candidates.c.overlap >= 0.65).order_by(
        candidates.c.overlap.desc(), candidates.c.id,
    ).limit(20)).mappings()
    return [{**row, "overlap": min(1.0, row.overlap)} for row in rows]


def deal_details(database, deal_id):
    row = database.execute(deals_query().where(agreement.id == deal_id)).mappings().one_or_none()
    if row is None:
        return None
    return {
        "deal": dict(row),
        "payments": [dict(item) for item in database.execute(
            payment_query().where(payment.deal_id == deal_id).order_by(payment.party),
        ).mappings()],
        "tickets": [dict(item) for item in database.execute(select(
            refund_tickets.c.party, refund_tickets.c.created_at,
        ).where(refund_tickets.c.deal_id == deal_id).order_by(refund_tickets.c.created_at)).mappings()],
        "disputes": [dict(item) for item in database.execute(select(
            deal_disputes.c.id, deal_disputes.c.state, deal_disputes.c.created_at,
        ).where(deal_disputes.c.deal_id == deal_id).order_by(deal_disputes.c.created_at.desc()).limit(20)).mappings()],
    }
