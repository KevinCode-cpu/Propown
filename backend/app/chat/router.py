from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from ..accounts.router import CompletedAccount, Database, private_response
from ..interest.schemas import Page
from . import repository
from .schemas import ChatMessage, History, InboxConversation, NewMessage, ReadReceipt

router = APIRouter(prefix="/conversations", tags=["Chat"], dependencies=[Depends(private_response)])


@router.get("")
def inbox(
    account: CompletedAccount, database: Database,
    limit: Annotated[int, Query(ge=1, le=100)] = 25, offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[InboxConversation]:
    items = repository.inbox(database, account.id, limit + 1, offset)
    return Page(items=items[:limit], next_offset=offset + limit if len(items) > limit else None)


@router.get("/unread-count")
def unread(account: CompletedAccount, database: Database) -> dict[str, int]:
    return {"count": repository.unread_count(database, account.id)}


@router.get("/{conversation_id}/messages")
def history(
    conversation_id: UUID, account: CompletedAccount, database: Database,
    limit: Annotated[int, Query(ge=1, le=100)] = 40,
    before_id: Annotated[int | None, Query(gt=0, le=2**53 - 1)] = None,
) -> History:
    return repository.history(database, account.id, str(conversation_id), limit, before_id)


@router.post("/{conversation_id}/messages")
def send(
    conversation_id: UUID, message: NewMessage, account: CompletedAccount, database: Database,
) -> ChatMessage:
    return repository.send(
        database, account.id, str(conversation_id), str(message.submission_key), message.text,
        profile_name=account.name,
    )


@router.patch("/{conversation_id}/read", status_code=204)
def mark_read(
    conversation_id: UUID, receipt: ReadReceipt, account: CompletedAccount, database: Database,
) -> None:
    repository.mark_read(database, account.id, str(conversation_id), receipt.through_id)
