from io import BytesIO
from uuid import uuid4

import pytest
from botocore.exceptions import ClientError
from fastapi import HTTPException
from PIL import Image
from pydantic import ValidationError
from sqlalchemy import select

from app.accounts.security import FirebaseIdentity
from app.config import Settings
from app.database import get_engine
from app.deployment import database_ready, required_migrations, validate_production
from app.models import property_photos
from app.seller import storage
from test_seller import complete_profile, listing_payload, preview, save


def test_supabase_engine_enforces_tls_and_preserves_certificate_verification():
    session_url = "postgresql+psycopg://propown_app.example:placeholder@aws-0-region.pooler.supabase.com:5432/postgres"
    session = get_engine(session_url + "?sslmode=disable")
    direct = get_engine("postgresql+psycopg://owner:placeholder@db.project.supabase.co/postgres?sslmode=verify-full")

    assert session.url.query["sslmode"] == "require"
    assert session.pool.size() == 3
    assert direct.url.query["sslmode"] == "verify-full"
    with pytest.raises(ValidationError, match="Session pooler"):
        Settings(migration_database_url=session_url.replace(":5432/", ":6543/"))


def test_local_database_has_all_deployment_migrations(preview):
    _, database, _ = preview
    assert required_migrations()
    assert database_ready(database)
    assert not database_ready(WithoutMigrations())


class WithoutMigrations:
    def scalars(self, _statement):
        return {"0010_request_limits"}


def test_production_requires_https_and_blocks_emulator(preview, monkeypatch):
    _, database, _ = preview
    monkeypatch.delenv("FIREBASE_AUTH_EMULATOR_HOST", raising=False)
    settings = Settings(
        app_environment="production", firebase_project_id="release-check",
        cors_origins=["https://propown.example.com"],
    )
    validate_production(settings, database)
    for change in (
        {"cors_origins": ["http://propown.example.com"]},
        {"cors_origins": ["https://localhost"]},
        {"cors_origins": ["https://propown.example.com/api"]},
        {"firebase_project_id": "demo-release"},
        {"allow_firebase_emulator": True},
        {"payment_mode": "razorpay_live"},
        {"photo_storage": "s3"},
    ):
        with pytest.raises(RuntimeError):
            validate_production(settings.model_copy(update=change), database)

    with pytest.raises(HTTPException) as pending:
        validate_production(settings, WithoutMigrations())
    assert pending.value.status_code == 503


class StubBucket:
    def __init__(self):
        self.photos = {}
        self.reads = []
        self.available = True

    def put_object(self, *, Bucket, Key, Body, ContentType):
        assert Bucket == "private-test" and ContentType == "image/webp"
        self.photos[Key] = Body

    def get_object(self, *, Bucket, Key):
        assert Bucket == "private-test"
        self.reads.append(Key)
        if not self.available:
            raise ClientError({"Error": {"Code": "AccessDenied"}}, "GetObject")
        return {"Body": BytesIO(self.photos[Key])}


def test_object_backed_photograph_uses_existing_authorization(preview, monkeypatch):
    client, database, identity = preview
    bucket = StubBucket()
    seller = identity["phone"]
    complete_profile(client)
    monkeypatch.setattr(storage, "object_client", lambda _: bucket)
    monkeypatch.setattr(storage, "get_settings", lambda: Settings(
        photo_storage="s3", photo_s3_bucket="private-test",
    ))
    listing = f"/api/v1/seller/properties/{uuid4()}"
    image = BytesIO()
    Image.new("RGB", (10, 10), "green").save(image, "PNG")
    draft = listing_payload(status="Draft", photo_order=[None])
    assert save(client, "POST", listing, draft, image.getvalue()).status_code == 201
    photo_id = client.get(listing).json()["photo_ids"][0]
    public_photo = f"/api/v1/property-photos/{photo_id}"
    owner_photo = f"{listing}/photos/{photo_id}"
    photo = database.execute(select(property_photos)).mappings().one()
    assert photo.image is None and photo.object_key in bucket.photos
    assert client.get(public_photo).status_code == 404 and bucket.reads == []
    original = client.get(owner_photo)
    assert original.status_code == 200 and original.headers["cache-control"] == "no-store"
    assert original.content == bucket.photos[photo.object_key]

    identity["phone"] = FirebaseIdentity("photo-outsider", "+916000000041")
    complete_profile(client)
    assert client.get(owner_photo).status_code == 404
    assert bucket.reads == [photo.object_key]

    identity["phone"] = seller
    published = listing_payload(photo_order=[photo_id])
    assert save(client, "PUT", listing, published).status_code == 200
    assert client.get(public_photo).content == original.content
    assert len(bucket.photos) == 1
    bucket.available = False
    assert client.get(public_photo).status_code == 503
    bucket.available = True
    assert client.patch(f"{listing}/status", json={"status":"Withdrawn"}).status_code == 204
    assert client.get(public_photo).status_code == 404
    assert client.get(owner_photo).content == original.content
