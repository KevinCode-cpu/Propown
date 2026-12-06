from functools import lru_cache
from logging import getLogger

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import HTTPException
from fastapi.responses import Response
from sqlalchemy.engine import RowMapping

from ..config import get_settings
from .photos import MAX_PHOTO_BYTES

log = getLogger(__name__)
media_type = "image/webp"


@lru_cache
def object_client(region: str):
    return boto3.client("s3", region_name=region, config=Config(
        connect_timeout=3, read_timeout=5, retries={"total_max_attempts": 2, "mode": "standard"},
    ))


def storage_error(error: Exception) -> HTTPException:
    log.warning("Listing photograph storage operation failed (%s)", type(error).__name__)
    return HTTPException(503, "Photograph storage is temporarily unavailable.")


def store_photo(photo_id: str, image: bytes) -> dict:
    settings = get_settings()
    if settings.photo_storage == "database":
        return {"image": image}
    if not settings.photo_s3_bucket:
        raise HTTPException(503, "Photograph storage is not configured.")
    key = f"listing-photos/{photo_id}.webp"
    try:
        object_client(settings.photo_s3_region).put_object(
            Bucket=settings.photo_s3_bucket, Key=key, Body=image, ContentType=media_type,
        )
    except (ClientError, BotoCoreError, OSError) as error:
        raise storage_error(error) from error
    return {"object_key": key}


def photo_response(photo: RowMapping | None) -> Response:
    if photo is None:
        raise HTTPException(404, "Photograph not found.")

    image = photo.image
    if image is None:
        settings = get_settings()
        if not settings.photo_s3_bucket:
            raise HTTPException(503, "Photograph storage is not configured.")
        try:
            body = object_client(settings.photo_s3_region).get_object(
                Bucket=settings.photo_s3_bucket, Key=photo.object_key,
            )["Body"]
            try:
                image = body.read(MAX_PHOTO_BYTES + 1)
            finally:
                body.close()
        except (ClientError, BotoCoreError, OSError) as error:
            raise storage_error(error) from error
        if not image or len(image) > MAX_PHOTO_BYTES:
            raise storage_error(ValueError("Unexpected photograph length."))
    return Response(image, media_type=media_type, headers={
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    })
