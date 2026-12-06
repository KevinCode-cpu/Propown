from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Path, Query

from ..accounts.router import CompletedAccount, Database, private_response
from . import repository
from .schemas import (
    Conversation, Direction, InterestNotification, InterestRequest, ListingInterest,
    Page, RespondToInterest, SendInterest,
)

router = APIRouter(dependencies=[Depends(private_response)])
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0)]


@router.get("/interest-requests", tags=["Interest requests"])
def inbox(
    account: CompletedAccount, database: Database, direction: Direction = "sent",
    limit: Limit = 25, offset: Offset = 0,
) -> Page[InterestRequest]:
    return repository.list_requests(database, account.id, direction, limit, offset)


@router.get("/interest-requests/by-property/{property_id}", tags=["Interest requests"])
def listing_state(
    property_id: Annotated[str, Path(min_length=1, max_length=64)],
    account: CompletedAccount, database: Database,
) -> ListingInterest:
    return repository.listing_interest(database, account.id, property_id)


@router.post("/interest-requests", tags=["Interest requests"])
def send(interest: SendInterest, account: CompletedAccount, database: Database) -> InterestRequest:
    return repository.send(database, account.id, interest.property_id, str(interest.submission_key))


@router.patch("/interest-requests/{request_id}", tags=["Interest requests"])
def respond(
    request_id: UUID, response: RespondToInterest, account: CompletedAccount, database: Database,
) -> InterestRequest:
    return repository.respond(database, account.id, str(request_id), response.status)


@router.get("/conversations/{conversation_id}", tags=["Conversations"])
def conversation(conversation_id: UUID, account: CompletedAccount, database: Database) -> Conversation:
    return repository.conversation(database, account.id, str(conversation_id))


@router.get("/notifications", tags=["Notifications"])
def notifications(
    account: CompletedAccount, database: Database, limit: Limit = 25, offset: Offset = 0,
) -> Page[InterestNotification]:
    return repository.list_notifications(database, account.id, limit, offset)


@router.get("/notifications/unread-count", tags=["Notifications"])
def unread(account: CompletedAccount, database: Database) -> dict[str, int]:
    return {"count": repository.unread_count(database, account.id)}


@router.patch("/notifications/read-all", status_code=204, tags=["Notifications"])
def read_all(account: CompletedAccount, database: Database):
    repository.mark_read(database, account.id)


@router.patch("/notifications/{notification_id}/read", status_code=204, tags=["Notifications"])
def read_one(notification_id: UUID, account: CompletedAccount, database: Database):
    repository.mark_read(database, account.id, str(notification_id))
