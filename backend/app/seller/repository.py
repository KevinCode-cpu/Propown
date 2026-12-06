import json
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.dialects.postgresql import insert as insert_pg
from sqlalchemy.engine import Connection, RowMapping
from ..availability.state import record_change
from ..interest.repository import close_pending_requests

from ..catalog.repository import public_columns
from ..models import private_locations, properties, property_photos
from .schemas import ListingDetail, ListingInput, ListingSummary
from .storage import store_photo

c = properties.c
locations = private_locations.c
photos = property_photos.c
editable = {"Draft", "Available", "Inactive"}
status_transitions = {
    "Available": {"Available", "Inactive", "Sold", "Withdrawn"},
    "Inactive": {"Available", "Sold", "Withdrawn"},
    "Reserved": {"Sold"},
}


def india_today():
    return datetime.now(ZoneInfo("Asia/Kolkata")).date()


def public_photo_path(photo_id: str) -> str:
    return f"/api/v1/property-photos/{photo_id}"


def owned_listing(database: Connection, owner_id: str, listing_id: str, *, lock: bool = False) -> RowMapping:
    query = select(properties).where(c.id == listing_id, c.owner_id == owner_id)
    listing = database.execute(query.with_for_update() if lock else query).mappings().one_or_none()
    if listing is None:
        raise HTTPException(404, "Listing not found.")
    return listing


def list_owned(database: Connection, owner_id: str) -> list[ListingSummary]:
    result = database.execute(
        select(c.id, c.title, c.district, c.area, c.unit, c.price_per_unit, c.status, c.admin_hidden)
        .where(c.owner_id == owner_id)
        .order_by(c.published.desc(), c.id)
    ).mappings()
    return [ListingSummary(**row) for row in result]


def get_owned(database: Connection, owner_id: str, listing_id: str) -> ListingDetail:
    row = database.execute(
        select(
            *public_columns, c.admin_hidden,
            func.ST_Y(locations.exact_location).label("exact_latitude"),
            func.ST_X(locations.exact_location).label("exact_longitude"),
            func.ST_AsGeoJSON(locations.boundary).label("boundary_json"),
        )
        .join(private_locations, locations.property_id == c.id)
        .where(c.owner_id == owner_id, c.id == listing_id)
    ).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "Listing not found.")
    photo_ids = database.execute(
        select(photos.id).where(photos.property_id == listing_id).order_by(photos.position)
    ).scalars().all()
    return ListingDetail(
        **row,
        approximate=(row.latitude, row.longitude),
        exact_location=(row.exact_latitude, row.exact_longitude),
        boundary=json.loads(row.boundary_json) if row.boundary_json else None,
        photo_ids=photo_ids,
    )


def save_photos(database: Connection, listing_id: str, order: list[str | None], images: list[bytes]) -> list[str]:
    existing = set(database.execute(select(photos.id).where(photos.property_id == listing_id)).scalars())
    retained = [photo_id for photo_id in order if photo_id is not None]
    if len(retained) != len(set(retained)) or not set(retained) <= existing or order.count(None) != len(images):
        raise HTTPException(422, "The photographs changed. Reload the listing and try again.")
    database.execute(delete(property_photos).where(photos.property_id == listing_id, photos.id.not_in(retained)))
    new_images = iter(images)
    result = []
    for position, photo_id in enumerate(order):
        if photo_id is None:
            photo_id = str(uuid4())
            database.execute(insert(property_photos).values(
                id=photo_id, property_id=listing_id, position=position, **store_photo(photo_id, next(new_images)),
            ))
        else:
            database.execute(update(property_photos).where(photos.id == photo_id).values(position=position))
        result.append(public_photo_path(photo_id))
    return result


def save_listing(
    database: Connection, owner_id: str, form: ListingInput, images: list[bytes], listing_id: str, *, create: bool
) -> None:
    if create:
        # The client keeps the same UUID if a request is retried after losing the response.
        existing = database.execute(
            select(c.id, c.owner_id, c.status).where(c.id == listing_id)
        ).mappings().one_or_none()
        if existing:
            if existing.owner_id != owner_id:
                raise HTTPException(409, "This listing identifier is unavailable.")
            if existing.status != form.status:
                raise HTTPException(409, "This listing already exists. Reopen it from My Listings.")
            return
    else:
        current = owned_listing(database, owner_id, listing_id, lock=True)
        if current.status not in editable or (current.status != "Draft" and form.status == "Draft"):
            raise HTTPException(409, "This listing cannot move to the requested status.")

    latitude, longitude = form.exact_location
    values = form.model_dump(exclude={
        "exact_location", "boundary", "location_confirmed", "declarations_accepted", "photo_order",
    })
    values["latitude"] = Decimal(str(latitude)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    values["longitude"] = Decimal(str(longitude)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    day = india_today()
    if create:
        created = database.execute(
            insert_pg(properties).values(
                id=listing_id, owner_id=owner_id, published=day, confirmed=day, photos=[], **values,
            ).on_conflict_do_nothing(index_elements=[c.id]).returning(c.id)
        ).scalar_one_or_none()
        if created is None:
            existing = owned_listing(database, owner_id, listing_id)
            if existing.status != form.status:
                raise HTTPException(409, "This listing already exists. Reopen it from My Listings.")
            return
    else:
        if form.status == "Available":
            values["confirmed"] = day
            if current.status == "Draft":
                values["published"] = day
        database.execute(update(properties).where(c.id == listing_id, c.owner_id == owner_id).values(**values))

    boundary = func.ST_SetSRID(func.ST_GeomFromGeoJSON(form.boundary.model_dump_json()), 4326) if form.boundary else None
    if boundary is not None and not database.scalar(select(func.ST_IsValid(boundary))):
        raise HTTPException(422, "Draw a boundary without crossing lines or overlapping points.")
    private_fields = {
        "exact_location": func.ST_SetSRID(func.ST_MakePoint(longitude, latitude), 4326),
        "boundary": boundary,
        "declared_at": func.now() if form.status == "Available" else None,
    }
    database.execute(
        insert_pg(private_locations).values(property_id=listing_id, **private_fields)
        .on_conflict_do_update(index_elements=[locations.property_id], set_=private_fields)
    )
    public_photos = save_photos(database, listing_id, form.photo_order, images)
    database.execute(update(properties).where(c.id == listing_id).values(photos=public_photos))
    if create or current.status != form.status or form.status == 'Available':
        record_change(database, listing_id, None if create else current.status, form.status, 'seller_saved', owner_id)
    database.commit()


def change_status(database: Connection, owner_id: str, listing_id: str, status: str) -> None:
    listing = owned_listing(database, owner_id, listing_id, lock=True)
    if status not in status_transitions.get(listing.status, set()):
        raise HTTPException(409, "This listing cannot move to the requested status.")
    values = {"status": status}
    if status == "Available":
        values["confirmed"] = india_today()
    if status in {"Sold", "Withdrawn"}:
        close_pending_requests(database, listing_id)
    database.execute(update(properties).where(c.id == listing_id, c.owner_id == owner_id).values(**values))
    record_change(database, listing_id, listing.status, status, 'seller_status', owner_id)
    database.commit()
