from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from ..accounts.router import CompletedAccount, Database, private_response
from ..catalog.visibility import publicly_available
from ..chat.repository import membership
from ..models import deal_disputes, messages, properties, reports
from ..payments.repository import participant_deal

router = APIRouter(tags=["Reports and disputes"], dependencies=[Depends(private_response)])
CaseState = Literal["Open", "In review", "Resolved", "Dismissed"]
open_cases = ("Open", "In review")
Categories = Literal["misleading", "duplicate", "unavailable", "contact_sharing", "harassment", "other"]


class CaseDetails(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    details: str = Field(min_length=3, max_length=1000)


class ReportInput(CaseDetails):
    category: Categories
    message_id: Annotated[int | None, Field(ge=1, le=2**53 - 1)] = None


class CaseReceipt(BaseModel):
    id: str
    state: CaseState


def submit_case(database, table, scope, **values):
    statement = insert(table).values(id=str(uuid4()), **values).on_conflict_do_nothing()
    row = database.execute(statement.returning(table.c.id, table.c.state)).mappings().one_or_none()
    if row is None:
        row = database.execute(select(table.c.id, table.c.state).where(
            *scope, table.c.state.in_(open_cases),
        )).mappings().one_or_none()
    if row is None:
        raise HTTPException(409, "This case changed. Please try submitting again.")
    database.commit()
    return CaseReceipt(**row)


@router.post("/properties/{property_id}/reports")
def report_property(property_id: Annotated[str, Path(min_length=1, max_length=64)], form: ReportInput,
                    account: CompletedAccount, database: Database) -> CaseReceipt:
    if form.message_id is not None:
        raise HTTPException(422, "Choose a conversation to report a message.")
    found = database.execute(select(properties.c.owner_id).where(
        properties.c.id == property_id, publicly_available,
    )).one_or_none()
    if found is None:
        raise HTTPException(404, "Listing not found.")
    if found.owner_id == account.id:
        raise HTTPException(403, "You cannot file a report against your own listing.")
    return submit_case(database, reports, [
        reports.c.reporter_id == account.id, reports.c.property_id == property_id,
    ], reporter_id=account.id, property_id=property_id, category=form.category, details=form.details)


@router.post("/conversations/{conversation_id}/reports")
def report_counterpart(conversation_id: UUID, form: ReportInput, account: CompletedAccount, database: Database) -> CaseReceipt:
    thread_id = str(conversation_id)
    member = membership(database, account.id, thread_id)
    other = member.seller_id if account.id == member.buyer_id else member.buyer_id
    if form.message_id is not None and database.scalar(select(messages.c.id).where(
        messages.c.id == form.message_id, messages.c.conversation_id == thread_id, messages.c.sender_id == other,
    )) is None:
        raise HTTPException(404, "Message not found.")
    return submit_case(database, reports, [
        reports.c.reporter_id == account.id, reports.c.conversation_id == thread_id,
        reports.c.message_id == form.message_id,
    ], reporter_id=account.id, reported_user_id=other, conversation_id=thread_id,
       message_id=form.message_id, category=form.category, details=form.details)


@router.post("/deals/{deal_id}/disputes")
def open_dispute(deal_id: UUID, form: CaseDetails, account: CompletedAccount, database: Database) -> CaseReceipt:
    deal, _ = participant_deal(database, account.id, str(deal_id))
    return submit_case(database, deal_disputes, [
        deal_disputes.c.reporter_id == account.id, deal_disputes.c.deal_id == deal.id,
    ], reporter_id=account.id, deal_id=deal.id, details=form.details)


@router.get("/deals/{deal_id}/disputes")
def own_disputes(deal_id: UUID, account: CompletedAccount, database: Database) -> list[CaseReceipt]:
    deal, _ = participant_deal(database, account.id, str(deal_id))
    rows = database.execute(select(deal_disputes.c.id, deal_disputes.c.state).where(
        deal_disputes.c.reporter_id == account.id, deal_disputes.c.deal_id == deal.id,
    ).order_by(deal_disputes.c.created_at.desc()).limit(20)).mappings()
    return [CaseReceipt(**row) for row in rows]
