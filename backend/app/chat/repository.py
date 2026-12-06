from datetime import timedelta

from sqlalchemy import case, func, insert, or_, select
from sqlalchemy.dialects.postgresql import insert as insert_pg
from sqlalchemy.engine import Connection, RowMapping
from fastapi import HTTPException

from ..models import conversation_reads, conversations, interest_requests, messages, moderation_events, properties, users
from .moderation import HISTORY_LIMIT, HISTORY_MINUTES, check_message
from .schemas import ChatMessage, History, InboxConversation

threads = conversations.c
requests = interest_requests.c
posts = messages.c
reads = conversation_reads.c
pairs = conversations.join(interest_requests, threads.request_id == requests.id)


def participates(account_id):
    return or_(requests.buyer_id == account_id, requests.seller_id == account_id)


def membership(database: Connection, account_id: str, conversation_id: str, *, lock=False) -> RowMapping:
    query = (
        select(requests.buyer_id, requests.seller_id, requests.property_id, requests.id.label('request_id'),
               requests.status.label('request_status'))
        .select_from(pairs)
        .where(threads.id == conversation_id, participates(account_id))
    )
    if lock:
        # Read the joined request state in a fresh statement after waiting for a cancellation.
        locked = database.scalar(select(threads.id).select_from(pairs).where(
            threads.id == conversation_id, participates(account_id),
        ).with_for_update(of=conversations))
        if not locked:
            raise HTTPException(404, "Conversation not found.")
    member = database.execute(query).mappings().one_or_none()
    if member is None:
        raise HTTPException(404, "Conversation not found.")
    return member


def read_cursor(conversation_id, account_id):
    return func.coalesce(
        select(reads.through_id)
        .where(reads.conversation_id == conversation_id, reads.user_id == account_id)
        .correlate(conversations, interest_requests)
        .scalar_subquery(),
        0,
    )


def message_result(row: RowMapping, account_id: str) -> ChatMessage:
    return ChatMessage(
        id=row.id, text="Message removed by moderation." if row.moderated_at else row.text,
        moderated=row.moderated_at is not None, mine=row.sender_id == account_id, sent_at=row.sent_at,
    )


def inbox(database: Connection, account_id: str, limit: int, offset: int) -> list[InboxConversation]:
    last_activity = (
        select(posts.sent_at)
        .where(posts.conversation_id == threads.id)
        .order_by(posts.id.desc()).limit(1).scalar_subquery()
    )
    unread = (
        select(func.count()).select_from(messages)
        .where(
            posts.conversation_id == threads.id,
            posts.sender_id != account_id,
            posts.id > read_cursor(threads.id, account_id),
        ).correlate(conversations).scalar_subquery()
    )
    activity_at = func.greatest(last_activity, threads.negotiated_at, threads.created_at).label("activity_at")
    rows = database.execute(
        select(
            threads.id, properties.c.title.label("property_title"), activity_at,
            case((requests.buyer_id == account_id, "Seller"), else_="Buyer").label("counterpart"),
            unread.label("unread"),
        )
        .select_from(pairs.join(properties, properties.c.id == requests.property_id))
        .where(participates(account_id))
        .order_by(activity_at.desc(), threads.id.desc())
        .limit(limit).offset(offset)
    ).mappings()
    return [InboxConversation(**row) for row in rows]


def unread_count(database: Connection, account_id: str) -> int:
    return database.scalar(
        select(func.count()).select_from(pairs.join(messages, posts.conversation_id == threads.id))
        .where(
            participates(account_id), posts.sender_id != account_id,
            posts.id > read_cursor(threads.id, account_id),
        )
    ) or 0


def history(database: Connection, account_id: str, conversation_id: str, limit: int, before_id: int | None) -> History:
    member = membership(database, account_id, conversation_id)
    peer_id = member.seller_id if account_id == member.buyer_id else member.buyer_id
    cursors = database.execute(
        select(read_cursor(conversation_id, account_id), read_cursor(conversation_id, peer_id))
    ).one()
    query = select(messages).where(posts.conversation_id == conversation_id)
    if before_id is not None:
        query = query.where(posts.id < before_id)
    rows = database.execute(query.order_by(posts.id.desc()).limit(limit + 1)).mappings().all()
    page = rows[:limit]
    return History(
        closed=member.request_status == 'Closed',
        items=[message_result(row, account_id) for row in reversed(page)],
        next_before_id=page[-1].id if len(rows) > limit else None,
        read_through=cursors[0],
        peer_read_through=cursors[1],
    )


def send(
    database: Connection, account_id: str, conversation_id: str, key: str, text: str, *, profile_name: str,
) -> ChatMessage:
    # Serialize sends within the conversation so message IDs follow commit order.
    member = membership(database, account_id, conversation_id, lock=True)
    existing = database.execute(
        select(messages).where(
            posts.conversation_id == conversation_id, posts.sender_id == account_id, posts.submission_key == key,
        )
    ).mappings().one_or_none()
    if existing is not None:
        if existing.text != text:
            raise HTTPException(409, "This submission key was used for a different message.")
        return message_result(existing, account_id)

    if member.request_status == 'Closed':
        raise HTTPException(409, 'This conversation closed when the deal was cancelled.')

    # Keep history checks inside the same lock as the insert. Parallel sends
    # from one sender must see the fragments that were already accepted.
    recent = database.scalars(
        select(posts.text).where(
            posts.conversation_id == conversation_id, posts.sender_id == account_id,
            posts.sent_at >= func.clock_timestamp() - timedelta(minutes=HISTORY_MINUTES),
        ).order_by(posts.id.desc()).limit(HISTORY_LIMIT)
    ).all()
    try:
        check_message(text, recent, profile_name=profile_name)
    except HTTPException:
        database.execute(insert_pg(moderation_events).values(
            conversation_id=conversation_id, sender_id=account_id,
            submission_key=key, event="contact_sharing",
        ).on_conflict_do_nothing(index_elements=["conversation_id", "sender_id", "submission_key"]))
        database.commit()
        raise
    row = database.execute(
        insert(messages).values(
            conversation_id=conversation_id, sender_id=account_id, submission_key=key, text=text,
        ).returning(*messages.c)
    ).mappings().one()
    database.commit()
    return message_result(row, account_id)


def mark_read(database: Connection, account_id: str, conversation_id: str, through_id: int) -> None:
    membership(database, account_id, conversation_id)
    actual = database.scalar(select(posts.id).where(posts.id == through_id, posts.conversation_id == conversation_id))
    if actual is None:
        raise HTTPException(404, "Message not found.")
    statement = insert_pg(conversation_reads).values(
        conversation_id=conversation_id, user_id=account_id, through_id=through_id,
    )
    database.execute(statement.on_conflict_do_update(
        index_elements=[reads.conversation_id, reads.user_id],
        set_={"through_id": statement.excluded.through_id},
        where=reads.through_id < statement.excluded.through_id,
    ))
    database.commit()


def revision(database: Connection, uid: str, conversation_id: str) -> tuple[int, int, int, int]:
    latest = select(func.max(posts.id)).where(posts.conversation_id == conversation_id).scalar_subquery()
    identity = users.c
    row = database.execute(
        select(
            func.coalesce(latest, 0), read_cursor(conversation_id, requests.buyer_id),
            read_cursor(conversation_id, requests.seller_id),
            threads.negotiation_revision,
        )
        .select_from(pairs.join(users, participates(identity.id)))
        .where(
            threads.id == conversation_id, identity.firebase_uid == uid, identity.active.is_(True),
            identity.name != "", identity.state != "", identity.district != "",
        )
    ).one_or_none()
    if row is None:
        raise HTTPException(404, "Conversation not found.")
    return tuple(row)

