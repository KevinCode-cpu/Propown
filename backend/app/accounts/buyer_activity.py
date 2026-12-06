from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, Query, Response
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert

from ..catalog.repository import public_columns, public_property
from ..catalog.schemas import PublicProperty
from ..catalog.visibility import publicly_available
from ..models import properties, recently_viewed_properties, saved_properties, users
from .router import CompletedAccount, Database

router = APIRouter(prefix="/users/me", tags=["Buyer activity"])
PropertyId = Annotated[str, Path(min_length=1, max_length=64)]
recent_limit = 30
saved_page_size = 24
saved = saved_properties.c
recent = recently_viewed_properties.c
recent_order = (recent.viewed_at.desc(), recent.property_id.desc())


class SavedPropertyPage(BaseModel):
    items: list[PublicProperty]
    next_offset: int | None


def require_public_property(database: Database, property_id: str) -> None:
    if database.scalar(
        select(properties.c.id).where(properties.c.id == property_id, publicly_available)
        .with_for_update(read=True, key_share=True, of=properties)
    ) is None:
        raise HTTPException(404, "Property not found.")


def lock_history(database: Database, user_id: str) -> None:
    # Serialize history writes per account so simultaneous views cannot exceed the limit.
    if database.scalar(
        select(users.c.id).where(users.c.id == user_id, users.c.active.is_(True))
        .with_for_update(key_share=True)
    ) is None:
        raise HTTPException(403, "This account is unavailable.")


@router.get("/saved-properties", response_model=SavedPropertyPage)
def list_saved(account: CompletedAccount, database: Database, offset: Annotated[int, Query(ge=0)] = 0):
    rows = database.execute(
        select(*public_columns).join(saved_properties, saved.property_id == properties.c.id)
        .where(saved.user_id == account.id, publicly_available)
        .order_by(saved.saved_at.desc(), saved.property_id.desc()).limit(saved_page_size + 1).offset(offset)
    ).mappings().all()
    return SavedPropertyPage(
        items=[public_property(row) for row in rows[:saved_page_size]],
        next_offset=offset + saved_page_size if len(rows) > saved_page_size else None,
    )


@router.get("/saved-properties/ids")
def list_saved_ids(account: CompletedAccount, database: Database) -> list[str]:
    return list(database.scalars(
        select(saved.property_id).join(properties, saved.property_id == properties.c.id)
        .where(saved.user_id == account.id, publicly_available)
    ))


@router.put("/saved-properties/{property_id}", status_code=204)
def save_property(property_id: PropertyId, account: CompletedAccount, database: Database) -> Response:
    require_public_property(database, property_id)
    database.execute(insert(saved_properties).values(user_id=account.id, property_id=property_id)
                     .on_conflict_do_nothing(index_elements=[saved.user_id, saved.property_id]))
    database.commit()
    return Response(status_code=204)


@router.delete("/saved-properties/{property_id}", status_code=204)
def unsave_property(property_id: PropertyId, account: CompletedAccount, database: Database) -> Response:
    database.execute(delete(saved_properties).where(saved.user_id == account.id, saved.property_id == property_id))
    database.commit()
    return Response(status_code=204)


@router.get("/recently-viewed", response_model=list[PublicProperty])
def list_recent_views(account: CompletedAccount, database: Database) -> list[PublicProperty]:
    rows = database.execute(
        select(*public_columns).join(recently_viewed_properties, recent.property_id == properties.c.id)
        .where(recent.user_id == account.id, publicly_available).order_by(*recent_order).limit(recent_limit)
    ).mappings()
    return [public_property(row) for row in rows]


@router.put("/recently-viewed/{property_id}", status_code=204)
def record_view(property_id: PropertyId, account: CompletedAccount, database: Database) -> Response:
    lock_history(database, account.id)
    require_public_property(database, property_id)
    viewed_at = func.statement_timestamp()
    database.execute(
        insert(recently_viewed_properties).values(user_id=account.id, property_id=property_id, viewed_at=viewed_at)
        .on_conflict_do_update(index_elements=[recent.user_id, recent.property_id], set_={"viewed_at": viewed_at})
    )
    overflow = select(recent.property_id).where(recent.user_id == account.id).order_by(*recent_order).offset(recent_limit)
    database.execute(delete(recently_viewed_properties).where(recent.user_id == account.id, recent.property_id.in_(overflow)))
    database.commit()
    return Response(status_code=204)


@router.delete("/recently-viewed", status_code=204)
def clear_recent_views(account: CompletedAccount, database: Database) -> Response:
    lock_history(database, account.id)
    database.execute(delete(recently_viewed_properties).where(recent.user_id == account.id))
    database.commit()
    return Response(status_code=204)
