from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy import func, select, update

from ..accounts.router import Database, private_response
from ..deals.repository import touch_conversation
from ..models import conversations, messages, properties, property_photos, reports, user_roles, users
from ..seller.storage import photo_response
from . import repository
from .access import Admin, audit
from .cases import CaseState, open_cases

router = APIRouter(prefix="/admin", tags=["Administration"], dependencies=[Depends(private_response)])
Section = Literal["users", "listings", "reports", "moderation", "deals", "payments", "disputes", "notifications", "audit"]
ListingId = Annotated[str, Path(min_length=1, max_length=64)]


class Reason(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    reason: str = Field(min_length=3, max_length=1000)


class UserAction(Reason):
    active: StrictBool


class ListingAction(Reason):
    hidden: StrictBool


class CaseAction(Reason):
    state: Literal["In review", "Resolved", "Dismissed"]
    expected_state: CaseState


@router.get("/overview")
def overview(admin: Admin, database: Database):
    return repository.overview(database)


@router.get("/records/{section}")
def records(section: Section, admin: Admin, database: Database,
            limit: Annotated[int, Query(ge=1, le=100)] = 20, offset: Annotated[int, Query(ge=0)] = 0,
            search: Annotated[str, Query(max_length=160)] = "", state: Annotated[str, Query(max_length=32)] = ""):
    return repository.list_rows(database, section, limit, offset, search.strip(), state)


@router.patch("/users/{account_id}", status_code=204)
def manage_account(account_id: UUID, form: UserAction, admin: Admin, database: Database):
    target = str(account_id)
    active = database.scalar(select(users.c.active).where(users.c.id == target).with_for_update())
    if active is None:
        raise HTTPException(404, "Account not found.")
    if not form.active and database.scalar(select(user_roles.c.role).where(
        user_roles.c.user_id == target, user_roles.c.role == "admin",
    )):
        raise HTTPException(409, "Revoke the account’s administrator role before suspending it.")
    if active != form.active:
        database.execute(update(users).where(users.c.id == target).values(active=form.active))
        audit(database, admin.id, "restore_user" if form.active else "suspend_user", target, form.reason)
    database.commit()


@router.get("/listings/{property_id}")
def listing_detail(property_id: ListingId, admin: Admin, database: Database):
    land = properties.c
    row = database.execute(repository.listing_query().add_columns(land.description, land.category).where(
        land.id == property_id,
    )).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "Listing not found.")
    photos = property_photos.c
    photo_ids = list(database.scalars(select(photos.id).where(photos.property_id == property_id).order_by(photos.position)))
    return {"listing": dict(row), "photos": photo_ids, "duplicates": repository.duplicate_candidates(database, property_id)}


@router.get("/listings/{property_id}/photos/{photo_id}")
def listing_photo(property_id: ListingId, photo_id: UUID, admin: Admin, database: Database):
    photos = property_photos.c
    photo = database.execute(select(photos.image, photos.object_key).where(
        photos.property_id == property_id, photos.id == str(photo_id),
    )).mappings().one_or_none()
    return photo_response(photo)


@router.patch("/listings/{property_id}", status_code=204)
def manage_listing(property_id: ListingId, form: ListingAction, admin: Admin, database: Database):
    land = properties.c
    hidden = database.scalar(select(land.admin_hidden).where(land.id == property_id).with_for_update())
    if hidden is None:
        raise HTTPException(404, "Listing not found.")
    if hidden != form.hidden:
        database.execute(update(properties).where(land.id == property_id).values(admin_hidden=form.hidden))
        audit(database, admin.id, "hide_listing" if form.hidden else "release_listing", property_id, form.reason)
    database.commit()


@router.get("/deals/{deal_id}")
def deal_details(deal_id: UUID, admin: Admin, database: Database):
    result = repository.deal_details(database, str(deal_id))
    if result is None:
        raise HTTPException(404, "Deal not found.")
    return result


@router.patch("/cases/{queue}/{case_id}", status_code=204)
def review_case(queue: Literal["reports", "disputes"], case_id: UUID, form: CaseAction, admin: Admin, database: Database):
    table = repository.case_queue[queue]
    case_ref = str(case_id)
    scope = table.c.id == case_ref
    current = database.scalar(select(table.c.state).where(scope).with_for_update())
    if current is None:
        raise HTTPException(404, "Case not found.")
    if current == form.state:
        return
    if current not in open_cases or current != form.expected_state:
        raise HTTPException(409, "The case state changed. Refresh the queue before continuing.")
    database.execute(update(table).where(scope).values(state=form.state))
    audit(database, admin.id, "update_report" if queue == "reports" else "update_dispute",
          case_ref, f"{current} → {form.state} | {form.reason}"[:1000])
    database.commit()


def reported_message(database, report_id):
    post = messages.c
    return database.execute(select(post.id, post.conversation_id, post.text, post.moderated_at).select_from(
        reports.join(messages, (reports.c.message_id == post.id)
                     & (reports.c.conversation_id == post.conversation_id) & (reports.c.reported_user_id == post.sender_id)),
    ).where(reports.c.id == report_id)).mappings().one_or_none()


@router.get("/reports/{report_id}/message")
def view_evidence(report_id: UUID, admin: Admin, database: Database):
    row = reported_message(database, str(report_id))
    if row is None:
        raise HTTPException(404, "No reported message was found.")
    audit(database, admin.id, "view_reported_message", report_id, "Opened report evidence")
    database.commit()
    return dict(row)


@router.patch("/reports/{report_id}/message", status_code=204)
def hide_message(report_id: UUID, form: Reason, admin: Admin, database: Database):
    row = reported_message(database, str(report_id))
    if row is None:
        raise HTTPException(404, "No reported message was found.")
    database.scalar(select(conversations.c.id).where(conversations.c.id == row.conversation_id).with_for_update())
    if database.execute(update(messages).where(
        messages.c.id == row.id, messages.c.moderated_at.is_(None),
    ).values(moderated_at=func.clock_timestamp())).rowcount:
        touch_conversation(database, row.conversation_id)
        audit(database, admin.id, "hide_reported_message", report_id, form.reason)
    database.commit()
