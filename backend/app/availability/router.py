from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict

from ..accounts.router import CompletedAccount, Database, private_response
from ..interest.schemas import AvailabilityAnswer, InterestNotification
from . import repository

router = APIRouter(tags=["Availability"], dependencies=[Depends(private_response)])


class Reply(BaseModel):
    model_config = ConfigDict(extra="forbid")
    answer: AvailabilityAnswer


class HistoryEntry(BaseModel):
    previous_status: str | None
    status: str
    reason: str
    happened_at: datetime


@router.post("/seller/properties/{property_id}/availability-check")
def check_now(property_id: UUID, account: CompletedAccount, database: Database) -> InterestNotification:
    return repository.check_now(database, account.id, str(property_id))


@router.post("/notifications/{notice_id}/availability")
def respond(notice_id: UUID, reply: Reply, account: CompletedAccount, database: Database) -> InterestNotification:
    return repository.respond(database, account.id, str(notice_id), reply.answer)


@router.get("/seller/properties/{property_id}/availability-history")
def history(property_id: UUID, account: CompletedAccount, database: Database,
            limit: Annotated[int, Query(ge=1, le=100)] = 25,
            offset: Annotated[int, Query(ge=0)] = 0) -> list[HistoryEntry]:
    return repository.history(database, account.id, str(property_id), limit, offset)
