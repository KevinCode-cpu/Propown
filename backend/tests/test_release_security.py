from uuid import uuid4

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import literal, text, update

from app.accounts import security
from app.config import Settings
from app.http_security import RequestProtection
from app import rate_limits
from app.models import account_request_limits
from app.rate_limits import account_limits
from test_seller import complete_profile, payment_deal, preview


def test_hosted_postgresql_uri_keeps_encoded_credentials_and_tls_options():
    credentials = "://propown:example%40password@postgres.example.com/propown?sslmode=require"

    assert Settings(database_url="postgresql" + credentials).database_url == (
        "postgresql+psycopg" + credentials
    )


@pytest.mark.parametrize(("project", "host", "allowed"), [
    ("propown-production", "127.0.0.1:9099", True),
    ("demo-propown", "localhost:9099", False),
    ("demo-propown", "localhost:65536", True),
    ("demo-propown", "auth.internal:9099", True),
    ("demo-propown", None, True),
])
def test_emulator_requires_loopback_demo_project_and_opt_in(monkeypatch, project, host, allowed):
    monkeypatch.setattr(security, "get_settings", lambda: Settings(
        firebase_project_id=project, allow_firebase_emulator=allowed,
    ))
    if host is None:
        monkeypatch.delenv("FIREBASE_AUTH_EMULATOR_HOST", raising=False)
    else:
        monkeypatch.setenv("FIREBASE_AUTH_EMULATOR_HOST", host)
    def unexpected_sdk(*args, **kwargs):
        pytest.fail("Unavailable authentication configuration reached the provider SDK.")
    monkeypatch.setattr(security, "firebase_app", unexpected_sdk)
    with pytest.raises(HTTPException) as denied:
        security.verify_firebase_token("test-token")
    assert denied.value.status_code == 503


@pytest.mark.parametrize(("mode", "claims", "status"), [
    ("production", {"uid":"account", "phone_number":"+916000000001", "firebase":{"sign_in_provider":"phone"}}, 200),
    ("emulator", {"uid":"account", "phone_number":"+916000000001", "firebase":{"sign_in_provider":"phone"}}, 200),
    ("production", {"uid":"account", "phone_number":"+916000000001", "firebase":{"sign_in_provider":"password"}}, 403),
    ("production", {"uid":"account", "phone_number":"+916000000001", "firebase":None}, 403),
    ("production", {"uid":"account", "phone_number":"+12025550100", "firebase":{"sign_in_provider":"phone"}}, 403),
    ("production", {"uid":"account", "email":"buyer@example.com", "email_verified":True, "firebase":{"sign_in_provider":"google.com"}}, 200),
    ("emulator", {"uid":"account", "email":"buyer@example.com", "email_verified":True,
                  "phone_number":"+916000000001", "firebase":{"sign_in_provider":"google.com"}}, 200),
    ("production", {"uid":"account", "email":"buyer@example.com", "email_verified":False, "firebase":{"sign_in_provider":"google.com"}}, 403),
    ("production", {"uid":"account", "email":"buyer@example.com", "email_verified":True, "firebase":{"sign_in_provider":"password"}}, 403),
    ("production", None, 401),
])
def test_token_requires_verified_contact_and_provider_revocation_check(monkeypatch, mode, claims, status):
    emulator = mode == "emulator"
    if emulator:
        monkeypatch.setenv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")
    else:
        monkeypatch.delenv("FIREBASE_AUTH_EMULATOR_HOST", raising=False)
    project = "demo-propown" if emulator else "propown-production"
    monkeypatch.setattr(security, "get_settings", lambda: Settings(
        firebase_project_id=project, allow_firebase_emulator=emulator,
    ))
    monkeypatch.setattr(security, "firebase_app", lambda project_id: project_id)

    def verified(token, *, app, check_revoked):
        assert token == "test-token"
        assert app == project and check_revoked
        if claims is None:
            raise security.auth.RevokedIdTokenError("revoked")
        return claims

    monkeypatch.setattr(security.auth, "verify_id_token", verified)
    if status == 200:
        assert security.verify_firebase_token("test-token") == security.FirebaseIdentity(
            "account", claims.get("phone_number"), claims.get("email"),
        )
    else:
        with pytest.raises(HTTPException) as denied:
            security.verify_firebase_token("test-token")
        assert denied.value.status_code == status


def test_http_limits_security_headers_and_webhook_exemption(monkeypatch):
    from app import http_security

    clock = [120]
    monkeypatch.setattr(http_security, "monotonic", lambda: clock[0])
    fixture = FastAPI()
    fixture.add_middleware(RequestProtection, limits={"read": 1, "write": 1, "socket": 1})

    @fixture.get("/api/v1/catalog-example")
    def read():
        return {"ok":True}

    @fixture.post("/api/v1/write-example")
    @fixture.post("/api/v1/payments/razorpay/webhook")
    def write():
        return {"ok":True}

    with TestClient(fixture) as client:
        read_path, write_path = "/api/v1/catalog-example", "/api/v1/write-example"
        headers = client.get(read_path).headers
        assert headers["x-content-type-options"] == "nosniff"
        assert headers["x-frame-options"] == "DENY"
        assert headers["referrer-policy"] == "no-referrer"
        assert headers["cache-control"] == "no-store"
        assert client.get(read_path).status_code == 429
        assert client.post(write_path).status_code == 200
        denied = client.post(write_path)
        assert denied.status_code == 429 and denied.headers["retry-after"] == "60"
        for _ in range(2):
            assert client.post("/api/v1/payments/razorpay/webhook").status_code == 200
        clock[0] += 60
        assert client.get(read_path).status_code == 200
        assert client.post(write_path).status_code == 200


def test_websocket_slot_is_released_on_disconnect(monkeypatch):
    from fastapi import WebSocket
    from starlette.websockets import WebSocketDisconnect

    from app import http_security
    monkeypatch.setattr(http_security, "monotonic", lambda: 120)
    fixture = FastAPI()
    fixture.add_middleware(RequestProtection, limits={"read": 10, "write": 10, "socket": 4}, socket_limit=1)

    @fixture.websocket("/api/v1/socket-example")
    async def socket(websocket: WebSocket):
        await websocket.accept()
        await websocket.receive()

    with TestClient(fixture) as client:
        with client.websocket_connect("/api/v1/socket-example"):
            with pytest.raises(WebSocketDisconnect) as denied:
                with client.websocket_connect("/api/v1/socket-example"):
                    pass
            assert denied.value.code == 1013
        with client.websocket_connect("/api/v1/socket-example"):
            pass


def test_chat_budget_counts_rejected_sends_and_recovers_next_window(payment_deal, monkeypatch):
    client, db, identity, _, seller, buyer, _, deal, _ = payment_deal
    monkeypatch.setitem(account_limits, "chat", 2)
    monkeypatch.setattr(rate_limits, "extract", lambda *_: literal(6000))
    thread = client.get(f"/api/v1/deals/{deal}").json()["conversation_id"]
    endpoint = f"/api/v1/conversations/{thread}/messages"

    def send(message):
        return client.post(endpoint, json={"submission_key":str(uuid4()),"text":message})

    assert send("Call me at 9876543210").status_code == 422
    assert send("Is this property available?").status_code == 200
    denied = send("Is this available tomorrow?")
    assert denied.status_code == 429 and denied.headers["cache-control"] == "no-store"
    assert len(client.get(endpoint).json()["items"]) == 1
    identity["phone"] = buyer
    assert send("I can inspect next week.").status_code == 200
    bucket = account_request_limits.c
    db.execute(update(account_request_limits).where(bucket.scope == "chat").values(window=bucket.window - 1))
    db.commit()
    identity["phone"] = seller
    assert send("The plot is currently available.").status_code == 200


def test_account_budget_is_shared_across_connections(preview, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from app.rate_limits import consume_account_request

    _, db, _ = preview
    schema = "propown_limit_test_" + uuid4().hex
    db.execute(text(f"CREATE SCHEMA {schema}"))
    db.execute(text(f"CREATE TABLE {schema}.account_request_limits (LIKE public.account_request_limits INCLUDING ALL)"))
    db.commit()
    monkeypatch.setitem(account_limits, "chat", 1)
    monkeypatch.setattr(rate_limits, "extract", lambda *_: literal(6000))
    gate = Barrier(2, timeout=5)
    account_id = str(uuid4())

    def attempt():
        with db.engine.connect() as connection:
            connection.execute(text(f"SET LOCAL search_path TO {schema}, public"))
            gate.wait()
            try:
                consume_account_request(connection, account_id, "chat")
            except HTTPException as denied:
                return denied.status_code
            return 200

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            first, second = pool.submit(attempt), pool.submit(attempt)
            assert sorted([first.result(), second.result()]) == [200, 429]
        assert db.scalar(text(f"SELECT used FROM {schema}.account_request_limits")) == 1
    finally:
        db.rollback()
        db.execute(text(f"DROP TABLE {schema}.account_request_limits"))
        db.execute(text(f"DROP SCHEMA {schema}"))
        db.commit()


def test_amount_and_private_fields_are_controlled_by_backend(payment_deal):
    client, db, identity, _, seller, buyer, outsider, deal, listing = payment_deal
    base = f"/api/v1/deals/{deal}"
    identity["phone"] = buyer
    response = client.post(f"{base}/payments/simulate", json={"amount_paise":100,"party":"seller"})
    assert response.json()["seller_status"] == "UNPAID"
    assert db.execute(text("SELECT amount_paise,party FROM commission_payments")).one() == (100000, "buyer")
    assert client.get(f"{base}/contact").status_code == 403
    identity["phone"] = seller
    assert client.post(f"{base}/payments/simulate").json()["unlocked_at"]
    contact = client.get(f"{base}/contact")
    assert contact.json()["mobile"] == buyer.mobile and contact.headers["cache-control"] == "no-store"
    identity["phone"] = outsider
    assert client.get(f"{base}/contact").status_code == 404
    assert client.get(f"/api/v1/seller/properties/{listing}").status_code == 404
    assert client.get("/api/v1/admin/overview").status_code == 403
