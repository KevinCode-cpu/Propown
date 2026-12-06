from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import ValidationError
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from ..accounts.router import CompletedAccount, Database, private_response
from ..catalog.visibility import publicly_available
from ..models import properties, property_photos
from . import repository
from .photos import MAX_PAYLOAD_BYTES, MAX_PHOTOS, MAX_REQUEST_BYTES, decode_photo
from .schemas import ListingDetail, ListingInput, ListingSummary, StatusUpdate
from .storage import photo_response


router = APIRouter(
    prefix="/seller/properties", tags=["My listings"], dependencies=[Depends(private_response)],
)
public_router = APIRouter(tags=["Public property catalog"])


Seller = CompletedAccount


@router.get("", response_model=list[ListingSummary])
def my_listings(account: Seller, database: Database):
    return repository.list_owned(database, account.id)


@router.get("/{listing_id}", response_model=ListingDetail)
def my_listing(listing_id: UUID, account: Seller, database: Database):
    return repository.get_owned(database, account.id, str(listing_id))


async def save_request(request: Request, account: Seller, database: Database, listing_id: UUID, *, create: bool):
    size = request.headers.get("content-length", "")
    if not size.isascii() or not size.isdecimal() or len(size) > 10:
        raise HTTPException(411, "A listing upload must provide its content length.")
    if int(size) > MAX_REQUEST_BYTES:
        raise HTTPException(413, "The listing upload is too large.")
    if request.headers.get("content-type", "").split(";")[0].lower() != "multipart/form-data":
        raise HTTPException(415, "Submit the listing as multipart form data.")
    async with request.form(max_files=MAX_PHOTOS, max_fields=1, max_part_size=MAX_PAYLOAD_BYTES) as form:
        payload = form.get("listing")
        files = form.getlist("photos")
        if not isinstance(payload, str) or any(not isinstance(file, UploadFile) for file in files):
            raise HTTPException(422, "Provide listing data and valid photographs.")
        try:
            listing = ListingInput.model_validate_json(payload)
        except ValidationError as error:
            details = error.errors(include_context=False, include_input=False, include_url=False)
            raise HTTPException(422, details) from error
        images = await run_in_threadpool(lambda: [decode_photo(file) for file in files])
        await run_in_threadpool(
            repository.save_listing, database, account.id, listing, images, str(listing_id), create=create,
        )
    return {"id": str(listing_id)}


@router.post("/{listing_id}", status_code=201)
async def create_listing(listing_id: UUID, request: Request, account: Seller, database: Database):
    return await save_request(request, account, database, listing_id, create=True)


@router.put("/{listing_id}")
async def update_listing(listing_id: UUID, request: Request, account: Seller, database: Database):
    return await save_request(request, account, database, listing_id, create=False)


@router.patch("/{listing_id}/status", status_code=204)
def update_status(listing_id: UUID, status: StatusUpdate, account: Seller, database: Database):
    repository.change_status(database, account.id, str(listing_id), status.status)


@router.get("/{listing_id}/photos/{photo_id}")
def private_photo(listing_id: UUID, photo_id: UUID, account: Seller, database: Database):
    repository.owned_listing(database, account.id, str(listing_id))
    photo = database.execute(select(property_photos.c.image, property_photos.c.object_key).where(
        property_photos.c.property_id == str(listing_id), property_photos.c.id == str(photo_id),
    )).mappings().one_or_none()
    return photo_response(photo)


@public_router.get("/property-photos/{photo_id}")
def public_photo(photo_id: UUID, database: Database):
    photo = database.execute(
        select(property_photos.c.image, property_photos.c.object_key)
        .join(properties, property_photos.c.property_id == properties.c.id)
        .where(property_photos.c.id == str(photo_id), publicly_available)
    ).mappings().one_or_none()
    return photo_response(photo)
