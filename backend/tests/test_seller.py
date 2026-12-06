import json
import os
from io import BytesIO
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import text, update

from app.accounts.security import FirebaseIdentity, verify_firebase_identity
from app.database import database_connection, get_engine
from app.main import app
from app.models import users


def test_private_endpoints_require_a_token():
    with TestClient(app) as client:
        for url in ("/api/v1/users/me", "/api/v1/seller/properties", "/api/v1/interest-requests", "/api/v1/notifications"):
            response = client.get(url)
            assert response.status_code == 401
            assert response.headers["WWW-Authenticate"] == "Bearer"


@pytest.fixture
def preview(monkeypatch):
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to a migrated PostgreSQL/PostGIS database.")
    with get_engine(url).connect() as connection:
        schema = connection.dialect.identifier_preparer.quote_schema(connection.dialect.default_schema_name)
        for name in (
            "users", "properties", "property_private_locations", "property_photos",
            "interest_requests", "conversations", "interest_notifications",
            "messages", "conversation_reads", "offers", "deals", "commission_payments",
            "contact_unlocks", "payment_webhook_events", "active_deal_listings", "deal_resolutions",
            "refund_tickets", "commission_refunds", "property_status_history",
            "user_roles", "admin_audit_logs", "reports", "deal_disputes", "moderation_events", "account_request_limits",
            "saved_properties", "recently_viewed_properties",
        ):
            connection.execute(text(f"CREATE TEMP TABLE {name} (LIKE {schema}.{name} INCLUDING ALL)"))
        connection.commit()
        identity = {"phone": FirebaseIdentity("firebase-a", "+916000000001")}
        monkeypatch.setitem(app.dependency_overrides, verify_firebase_identity, lambda: identity["phone"])
        monkeypatch.setitem(app.dependency_overrides, database_connection, lambda: connection)
        try:
            # Test scenarios model separate clients while exercising the real request limits.
            with TestClient(app, client=(f"preview-{uuid4().hex}", 50000)) as client:
                yield client, connection, identity
        finally:
            connection.invalidate()


profile = {"name": "Test Seller", "state": "Jharkhand", "district": "Ramgarh", "locality": "Kuju", "unit": "Dismil"}


def complete_profile(client):
    account = client.get("/api/v1/users/me")
    assert account.status_code == 200
    assert account.headers["Cache-Control"] == "no-store"
    finished = client.put("/api/v1/users/me", json=profile)
    assert finished.status_code == 200
    assert finished.json()["complete"]
    return finished.json()


def listing_payload(**changes):
    return {
        "title": "Private plot in Ramgarh",
        "description": "An open parcel with a nearby road and level land.",
        "category": "Residential",
        "state": "Jharkhand",
        "district": "Ramgarh",
        "locality": "Kuju",
        "road": "Gravel access",
        "features": ["Level land"],
        "unit": "Dismil",
        "area": 10,
        "pricePerUnit": 20000,
        "status": "Available",
        "location_confirmed": True,
        "declarations_accepted": True,
        "exact_location": [23.64123, 85.50678],
        "boundary": {
            "type": "Polygon",
            "coordinates": [[[85.50, 23.64], [85.51, 23.64], [85.51, 23.65], [85.50, 23.64]]],
        },
        "photo_order": [],
        **changes,
    }


def save(client, method, url, payload, photo=None):
    parts = [("listing", (None, json.dumps(payload)))]
    if photo is not None:
        parts.append(("photos", ("field.png", photo, "image/png")))
    return client.request(method, url, files=parts)


def test_profile_identity_is_verified_and_disabled_accounts_stay_disabled(preview):
    client, connection, identity = preview
    setup = client.get("/api/v1/users/me").json()
    assert not setup["complete"]
    assert client.get("/api/v1/seller/properties").status_code == 403
    assert client.put("/api/v1/users/me", json={**profile, "mobile": "+916000000002"}).status_code == 422
    finished = complete_profile(client)
    assert finished["id"] == setup["id"]
    assert finished["mobile"] == identity["phone"].mobile
    assert "firebase_uid" not in finished
    connection.execute(update(users).where(users.c.id == setup["id"]).values(active=False))
    connection.commit()
    assert client.get("/api/v1/users/me").status_code == 403
    assert client.get("/api/v1/seller/properties").status_code == 403


def test_listing_lifecycle_and_owner_privacy(preview):
    client, _, identity = preview
    complete_profile(client)
    first_identity = identity["phone"]
    listing_id = str(uuid4())
    seller_url = f"/api/v1/seller/properties/{listing_id}"
    public_url = f"/api/v1/properties/{listing_id}"
    image = BytesIO()
    exif = Image.Exif()
    exif[270] = "Private location data"
    Image.new("RGB", (10, 10), "green").save(image, "PNG", exif=exif)
    draft = listing_payload(status="Draft", declarations_accepted=False, photo_order=[None])
    assert save(client, "POST", seller_url, draft, image.getvalue()).status_code == 201
    assert save(client, "POST", seller_url, draft, image.getvalue()).status_code == 201
    assert len(client.get("/api/v1/seller/properties").json()) == 1
    assert client.get(public_url).status_code == 404

    owned = client.get(seller_url).json()
    assert owned["exact_location"] == pytest.approx(draft["exact_location"])
    assert owned["boundary"]["type"] == "Polygon"
    [photo_id] = owned["photo_ids"]
    photo = client.get(f"{seller_url}/photos/{photo_id}")
    assert photo.status_code == 200 and photo.headers["Content-Type"] == "image/webp"
    assert not Image.open(BytesIO(photo.content)).getexif()
    [photo_url] = owned["photos"]
    assert client.get(photo_url).status_code == 404

    identity["phone"] = FirebaseIdentity("firebase-b", "+916000000002")
    complete_profile(client)
    assert client.get("/api/v1/seller/properties").json() == []
    assert client.get(seller_url).status_code == 404
    assert client.get(f"{seller_url}/photos/{photo_id}").status_code == 404
    assert save(client, "PUT", seller_url, listing_payload()).status_code == 404
    assert client.patch(f"{seller_url}/status", json={"status": "Sold"}).status_code == 404

    identity["phone"] = first_identity
    assert client.patch(f"{seller_url}/status", json={"status": "Available"}).status_code == 409
    assert save(client, "PUT", seller_url, listing_payload(declarations_accepted=False)).status_code == 422
    assert save(client, "PUT", seller_url, listing_payload(photo_order=[photo_id])).status_code == 200
    public = client.get(public_url).json()
    assert public["approximate"] == [23.6, 85.5]
    assert {"owner_id", "mobile", "boundary", "exact_location", "photo_ids"}.isdisjoint(public)
    assert client.get(photo_url).status_code == 200
    assert client.patch(f"{seller_url}/status", json={"status": "Sold"}).status_code == 204
    assert client.get(public_url).status_code == 404
    assert client.get(photo_url).status_code == 404


def test_reject_public_contact_text_and_invalid_images_atomically(preview):
    client, _, _ = preview
    complete_profile(client)
    url = f"/api/v1/seller/properties/{uuid4()}"
    assert save(client, "POST", url, listing_payload(road="Call 98765 43210")).status_code == 422
    assert save(client, "POST", url, listing_payload(photo_order=[None]), b"not a photo").status_code == 422
    assert client.get("/api/v1/seller/properties").json() == []


def test_interest_acceptance_creates_one_private_conversation_and_notifications(preview):
    client, _, identity = preview
    seller = identity["phone"]
    complete_profile(client)
    listing_id = str(uuid4())
    seller_listing = f"/api/v1/seller/properties/{listing_id}"
    assert save(client, "POST", seller_listing, listing_payload()).status_code == 201
    assert client.get(f"/api/v1/properties/{listing_id}").json()["interestOpen"] is True

    buyer = FirebaseIdentity("firebase-b", "+916000000002")
    identity["phone"] = buyer
    complete_profile(client)
    request_url = "/api/v1/interest-requests"
    payload = {"property_id": listing_id, "submission_key": str(uuid4())}
    sent = client.post(request_url, json=payload)
    assert sent.status_code == 200
    assert sent.headers["Cache-Control"] == "no-store"
    record = sent.json()
    assert record["direction"] == "sent" and record["status"] == "Pending"
    assert {"buyer_id", "seller_id", "mobile", "name", "submission_key"}.isdisjoint(record)
    request_id = record["id"]
    assert client.post(request_url, json=payload).json()["id"] == request_id
    assert client.post(request_url, json={**payload, "submission_key": str(uuid4())}).status_code == 409
    assert client.patch(f"{request_url}/{request_id}", json={"status": "Accepted"}).status_code == 403
    state = client.get(f"{request_url}/by-property/{listing_id}").json()
    assert state["reason"] == "open_request" and not state["can_send"]

    identity["phone"] = seller
    seller_box = client.get(f"{request_url}?direction=received").json()
    assert [item["id"] for item in seller_box["items"]] == [request_id]
    [notice] = client.get("/api/v1/notifications").json()["items"]
    assert notice["direction"] == "received" and notice["event"] == "Pending" and not notice["read"]
    assert client.patch(f"/api/v1/notifications/{notice['id']}/read").status_code == 204
    assert client.get("/api/v1/notifications/unread-count").json()["count"] == 0
    assert client.patch(f"{request_url}/{request_id}", json={"status": "Withdrawn"}).status_code == 403
    accepted = client.patch(f"{request_url}/{request_id}", json={"status": "Accepted"}).json()
    assert accepted["status"] == "Accepted" and accepted["direction"] == "received"
    conversation_id = accepted["conversation_id"]
    assert conversation_id
    repeated = client.patch(f"{request_url}/{request_id}", json={"status": "Accepted"}).json()
    assert repeated["conversation_id"] == conversation_id
    conversation_url = f"/api/v1/conversations/{conversation_id}"
    assert client.get(conversation_url).json()["counterpart"] == "Buyer"

    identity["phone"] = buyer
    [notice] = client.get("/api/v1/notifications").json()["items"]
    assert notice["event"] == "Accepted" and not notice["read"]
    assert client.patch("/api/v1/notifications/read-all").status_code == 204
    assert client.get("/api/v1/notifications/unread-count").json()["count"] == 0
    thread = client.get(conversation_url).json()
    assert thread["counterpart"] == "Seller" and thread["property_id"] == listing_id
    assert {"buyer_id", "seller_id", "mobile", "name", "exact_location", "boundary"}.isdisjoint(thread)

    identity["phone"] = FirebaseIdentity("firebase-c", "+916000000003")
    complete_profile(client)
    assert client.get(conversation_url).status_code == 404
    assert client.patch(f"{request_url}/{request_id}", json={"status": "Rejected"}).status_code == 404
    assert client.patch(f"/api/v1/notifications/{notice['id']}/read").status_code == 404
    assert client.get(f"{request_url}?direction=received").json()["items"] == []
    assert client.get("/api/v1/notifications").json()["items"] == []


def test_declining_withdrawing_and_sold_listing_close_requests(preview):
    client, _, identity = preview
    seller = identity["phone"]
    complete_profile(client)
    listing_id = str(uuid4())
    seller_listing = f"/api/v1/seller/properties/{listing_id}"
    assert save(client, "POST", seller_listing, listing_payload()).status_code == 201
    request_url = "/api/v1/interest-requests"
    payload = {"property_id": listing_id, "submission_key": str(uuid4())}
    assert client.post(request_url, json=payload).status_code == 403
    state = client.get(f"{request_url}/by-property/{listing_id}").json()
    assert not state["can_send"] and state["reason"] == "own_listing"

    buyer = FirebaseIdentity("firebase-b", "+916000000002")
    identity["phone"] = buyer
    complete_profile(client)
    first_url = f"{request_url}/{client.post(request_url, json=payload).json()['id']}"
    assert client.patch(first_url, json={"status": "Withdrawn"}).json()["status"] == "Withdrawn"
    assert client.post(request_url, json=payload).json()["status"] == "Withdrawn"
    second_url = f"{request_url}/{client.post(request_url, json={**payload, 'submission_key': str(uuid4())}).json()['id']}"

    identity["phone"] = seller
    rejected = client.patch(second_url, json={"status": "Rejected"}).json()
    assert rejected["status"] == "Rejected" and rejected["conversation_id"] is None

    identity["phone"] = buyer
    page = client.get(f"{request_url}?direction=sent&limit=1").json()
    assert page["items"][0]["status"] == "Rejected" and page["next_offset"] == 1
    second_page = client.get(f"{request_url}?direction=sent&limit=1&offset=1").json()
    assert second_page["items"][0]["status"] == "Withdrawn" and second_page["next_offset"] is None
    third_payload = {**payload, "submission_key": str(uuid4())}
    third_id = client.post(request_url, json=third_payload).json()["id"]

    identity["phone"] = seller
    assert client.patch(f"{seller_listing}/status", json={"status": "Sold"}).status_code == 204
    assert client.patch(f"{request_url}/{third_id}", json={"status": "Accepted"}).status_code == 409

    identity["phone"] = buyer
    latest = client.get(f"{request_url}/by-property/{listing_id}").json()
    assert not latest["can_send"]
    assert latest["latest"]["status"] == "Closed" and not latest["latest"]["property_available"]
    assert client.post(request_url, json=third_payload).json()["status"] == "Closed"
    assert client.post(request_url, json={**payload, "submission_key": str(uuid4())}).status_code == 409
    assert {item["event"] for item in client.get("/api/v1/notifications").json()["items"]} == {"Rejected", "Closed"}


def test_chat_history_read_receipts_and_participant_permissions(preview):
    from app.chat.repository import revision

    client, connection, identity = preview
    seller = identity["phone"]
    buyer = FirebaseIdentity("buyer-for-chat", "+916000000002")
    request_url = "/api/v1/interest-requests"
    threads = "/api/v1/conversations"

    def make_conversation(title):
        listing_id = str(uuid4())
        identity["phone"] = seller
        assert save(client, "POST", f"/api/v1/seller/properties/{listing_id}", listing_payload(title=title)).status_code == 201
        identity["phone"] = buyer
        pending = client.post(request_url, json={"property_id": listing_id, "submission_key": str(uuid4())}).json()
        identity["phone"] = seller
        return client.patch(f"{request_url}/{pending['id']}", json={"status": "Accepted"}).json()["conversation_id"]

    complete_profile(client)
    identity["phone"] = buyer
    complete_profile(client)
    first = make_conversation("First chat test plot")
    second = make_conversation("Second chat test plot")
    first_path = f"{threads}/{first}"
    second_path = f"{threads}/{second}"

    identity["phone"] = buyer
    body = {"text": "Would you consider ₹25,00,000 for the plot?", "submission_key": str(uuid4())}
    sent = client.post(f"{first_path}/messages", json=body)
    assert sent.status_code == 200
    record = sent.json()
    assert record["mine"] and "sender_id" not in record and "mobile" not in record
    assert client.post(f"{first_path}/messages", json=body).json()["id"] == record["id"]
    assert client.post(f"{first_path}/messages", json={**body, "text": "Updated text"}).status_code == 409
    assert client.post(f"{first_path}/messages", json={
        "text": "Call 98765 43210 or email test@example.com", "submission_key": str(uuid4()),
    }).status_code == 422
    assert client.post(f"{first_path}/messages", json={
        "text": "you can reach me at six zero zero one seven four six four eight nine",
        "submission_key": str(uuid4()),
    }).status_code == 422
    assert client.post(f"{first_path}/messages", json={
        "text": "meet me at: шесть ноль ноль один семь четыре шесть четыре восемь девять",
        "submission_key": str(uuid4()),
    }).status_code == 422
    for restricted in (
        "Find me on Facebook as Example User",
        "Ask for Test Seller in town.",
        "Meet me at City Cafe tomorrow at 3 pm.",
        "dGVzdEBleGFtcGxlLm9yZw==",
        "data:image/png;base64,AAAB",
    ):
        rejected = client.post(f"{first_path}/messages", json={"text": restricted, "submission_key": str(uuid4())})
        assert rejected.status_code == 422
        assert "Contact details" in rejected.json()["detail"]
    assert client.post(f"{first_path}/messages", json={
        "text": "Plain text", "submission_key": str(uuid4()), "attachment": "contact.vcf",
    }).status_code == 422
    assert client.post(
        f"{first_path}/messages",
        data={"text": "Plain text", "submission_key": str(uuid4())},
        files={"file": ("contact.vcf", b"BEGIN:VCARD", "text/vcard")},
    ).status_code == 422
    another = client.post(f"{second_path}/messages", json={
        "text": "Is there road access?", "submission_key": str(uuid4()),
    }).json()
    assert client.get(f"{threads}/unread-count").json()["count"] == 0
    assert revision(connection, buyer.uid, first) == (record["id"], 0, 0, 0)

    identity["phone"] = seller
    assert client.get(f"{threads}/unread-count").json()["count"] == 2
    unread = {item["id"]: item["unread"] for item in client.get(threads).json()["items"]}
    assert unread == {first: 1, second: 1}
    page = client.get(f"{first_path}/messages").json()
    assert len(page["items"]) == 1 and not page["items"][0]["mine"]
    assert client.patch(f"{first_path}/read", json={"through_id": another["id"]}).status_code == 404
    assert client.patch(f"{first_path}/read", json={"through_id": record["id"]}).status_code == 204
    assert client.get(f"{threads}/unread-count").json()["count"] == 1
    reply = client.post(f"{first_path}/messages", json={
        "text": "Yes, the public road borders the plot.", "submission_key": str(uuid4()),
    }).json()

    identity["phone"] = buyer
    recent = client.get(f"{first_path}/messages?limit=1").json()
    assert recent["peer_read_through"] == record["id"]
    assert recent["items"][0]["id"] == reply["id"]
    older = client.get(f"{first_path}/messages?before_id={recent['next_before_id']}").json()
    assert older["items"][0]["id"] == record["id"] and older["next_before_id"] is None
    assert client.patch(f"{first_path}/read", json={"through_id": reply["id"]}).status_code == 204
    assert client.patch(f"{first_path}/read", json={"through_id": record["id"]}).status_code == 204
    assert client.get(f"{first_path}/messages").json()["read_through"] == reply["id"]

    assert client.post(f"{first_path}/messages", json={
        "text": "chhe zero zero ek", "submission_key": str(uuid4()),
    }).status_code == 200
    identity["phone"] = seller
    assert client.post(f"{first_path}/messages", json={
        "text": "The asking price is ₹25,00,000.", "submission_key": str(uuid4()),
    }).status_code == 200
    identity["phone"] = buyer
    assert client.post(f"{first_path}/messages", json={
        "text": "सात चार छह चार आठ नौ", "submission_key": str(uuid4()),
    }).status_code == 422
    assert len(client.get(f"{first_path}/messages").json()["items"]) == 4

    identity["phone"] = FirebaseIdentity("unrelated-chat-account", "+916000000003")
    complete_profile(client)
    assert client.get(threads).json()["items"] == []
    assert client.get(f"{first_path}/messages").status_code == 404
    assert client.post(f"{first_path}/messages", json=body).status_code == 404
    assert client.patch(f"{first_path}/read", json={"through_id": record["id"]}).status_code == 404


def test_negotiation_transitions_confirmations_and_immutable_terms(preview):
    api = "/api/v1"
    client, connection, identity = preview
    seller = identity["phone"]
    buyer = FirebaseIdentity("first-negotiation-buyer", "+916000000002")
    other_buyer = FirebaseIdentity("competing-negotiation-buyer", "+916000000003")
    complete_profile(client)
    listing_id = str(uuid4())
    listing_url = f"{api}/seller/properties/{listing_id}"
    assert save(client, "POST", listing_url, listing_payload()).status_code == 201

    def thread_for(participant):
        identity["phone"] = participant
        complete_profile(client)
        request = client.post(f"{api}/interest-requests", json={
            "property_id": listing_id, "submission_key": str(uuid4()),
        }).json()
        identity["phone"] = seller
        accepted = client.patch(f"{api}/interest-requests/{request['id']}", json={"status": "Accepted"})
        assert accepted.status_code == 200
        return f"{api}/conversations/{accepted.json()['conversation_id']}"

    thread = thread_for(buyer)
    competing = thread_for(other_buyer)
    offers_url = f"{thread}/offers"
    negotiation_url = f"{thread}/negotiation"

    def terms(**changes):
        return {"area": "20.0000", "price_per_unit": "100000.00", "unit": "Dismil", "submission_key": str(uuid4()), **changes}

    def action(url, offer_id, verb):
        return client.patch(f"{url}/{offer_id}", json={"action": verb})

    identity["phone"] = buyer
    assert client.get(negotiation_url).json()["available"]
    assert client.post(offers_url, json=terms(total_value="1.00")).status_code == 422
    assert client.post(offers_url, json=terms(unit="Katha")).status_code == 422
    assert client.post(offers_url, json=terms(area="0.00001")).status_code == 422
    first = client.post(offers_url, json=terms()).json()
    assert first["mine"] and "author_id" not in first
    assert action(offers_url, first["id"], "accept").status_code == 403
    assert action(offers_url, first["id"], "confirm").status_code == 409
    assert client.post(offers_url, json=terms()).status_code == 409
    identity["phone"] = seller
    assert action(offers_url, first["id"], "withdraw").status_code == 403
    assert action(offers_url, first["id"], "reject").json()["status"] == "Rejected"
    identity["phone"] = buyer
    second = client.post(offers_url, json=terms()).json()
    assert action(offers_url, second["id"], "withdraw").json()["status"] == "Withdrawn"
    original = client.post(offers_url, json=terms(price_per_unit="95000")).json()

    identity["phone"] = other_buyer
    competing_offers = f"{competing}/offers"
    competing_offer = client.post(competing_offers, json=terms()).json()
    assert client.get(negotiation_url).status_code == 404
    assert action(competing_offers, original["id"], "accept").status_code == 404
    identity["phone"] = seller
    assert action(competing_offers, competing_offer["id"], "accept").status_code == 200
    assert action(competing_offers, competing_offer["id"], "confirm").status_code == 200

    body = terms(counter_to_id=original["id"])
    counter = client.post(offers_url, json=body).json()
    assert client.post(offers_url, json=body).json() == counter
    assert client.post(offers_url, json={**body, "price_per_unit": "90000"}).status_code == 409
    assert counter["status"] == "Pending" and counter["counter_to_id"] == original["id"]
    assert action(offers_url, original["id"], "accept").status_code == 409
    identity["phone"] = buyer
    status = client.get(f"{negotiation_url}?limit=1").json()
    assert not status["active_offer"]["mine"]
    assert status["items"][0]["status"] == "Countered" and status["next_offset"] == 1
    assert action(offers_url, counter["id"], "accept").json()["status"] == "Accepted"
    one = action(offers_url, counter["id"], "confirm").json()
    assert one["buyer_confirmed_at"] and one["seller_confirmed_at"] is None
    assert one["status"] == "Accepted"
    assert action(offers_url, counter["id"], "confirm").json() == one
    assert client.get(f"{api}/deals").json()["items"] == []

    identity["phone"] = seller
    assert action(offers_url, counter["id"], "confirm").json()["status"] == "Confirmed"
    snapshot = client.get(negotiation_url).json()["deal"]
    assert snapshot["offer_id"] == counter["id"]
    assert snapshot["area"] == "20.0000" and snapshot["price_per_unit"] == "100000.00"
    assert snapshot["square_metres_per_unit"] == "40.468564224"
    assert snapshot["total_value"] == "2000000.00"
    assert snapshot["commission_per_party"] == "1000.00" and snapshot["combined_commission"] == "2000.00"
    assert action(offers_url, counter["id"], "confirm").json()["status"] == "Confirmed"
    assert action(offers_url, counter["id"], "withdraw").status_code == 409
    assert connection.scalar(text("SELECT count(*) FROM deals")) == 1
    assert save(client, "PUT", listing_url, listing_payload(
        title="Updated property listing", area=30, pricePerUnit=120000,
    )).status_code == 200
    deal_url = f"{api}/deals/{snapshot['id']}"
    assert client.get(deal_url).json() == snapshot
    assert client.get(deal_url).headers["Cache-Control"] == "no-store"
    assert client.get(f"{api}/properties/{listing_id}").status_code == 200

    identity["phone"] = other_buyer
    assert action(competing_offers, competing_offer["id"], "confirm").status_code == 409
    assert client.get(deal_url).status_code == 404
    assert client.get(f"{api}/deals").json()["items"] == []
    identity["phone"] = buyer
    assert client.get(f"{api}/deals").json()["items"] == [snapshot]
    assert client.get(deal_url).json() == snapshot


def test_deal_totals_and_commission_round_half_up_to_paisa():
    from decimal import Decimal

    from app.deals.repository import amount, commission

    assert amount(Decimal("0.5"), Decimal("0.03")) == Decimal("0.02")
    assert commission(Decimal("9.99")) == (Decimal("0.00"), Decimal("0.00"))
    assert commission(Decimal("10.00")) == (Decimal("0.01"), Decimal("0.02"))
    assert amount(Decimal("99999999999999.9999"), Decimal("9999999999999999.99")) == Decimal(
        "999999999999999998000000000000.00",
    )


@pytest.fixture
def payment_deal(preview, monkeypatch):
    from app.config import Settings, get_settings

    client, connection, identity = preview
    seller = identity["phone"]
    buyer = FirebaseIdentity("payment-test-buyer", "+916000000002")
    outsider = FirebaseIdentity("payment-test-outsider", "+916000000003")
    settings = Settings(
        firebase_project_id="demo-propown", allow_firebase_emulator=True, payment_mode="local_test",
        razorpay_key_id="rzp_test_example", razorpay_key_secret="checkout-test", razorpay_webhook_secret="hook-test",
    )
    monkeypatch.setenv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")
    monkeypatch.setitem(app.dependency_overrides, get_settings, lambda: settings)

    listing_id = str(uuid4())
    complete_profile(client)
    listing = f"/api/v1/seller/properties/{listing_id}"
    assert save(client, "POST", listing, listing_payload()).status_code == 201

    for person in (outsider, buyer):
        identity["phone"] = person
        complete_profile(client)
        pending = client.post("/api/v1/interest-requests", json={
            "property_id": listing_id, "submission_key": str(uuid4()),
        }).json()
    identity["phone"] = seller
    response = client.patch(f"/api/v1/interest-requests/{pending['id']}", json={"status": "Accepted"}).json()
    thread = f"/api/v1/conversations/{response['conversation_id']}"
    offer = client.post(f"{thread}/offers", json={
        "area": "20.0000", "price_per_unit": "100000.00", "unit": "Dismil", "submission_key": str(uuid4()),
    }).json()
    offer_url = f"{thread}/offers/{offer['id']}"
    assert client.patch(offer_url, json={"action": "confirm"}).status_code == 409
    identity["phone"] = buyer
    assert client.patch(offer_url, json={"action": "accept"}).status_code == 200
    assert client.patch(offer_url, json={"action": "confirm"}).status_code == 200
    identity["phone"] = seller
    assert client.patch(offer_url, json={"action": "confirm"}).status_code == 200
    deal = client.get(f"{thread}/negotiation").json()["deal"]
    return client, connection, identity, settings, seller, buyer, outsider, deal["id"], listing_id


def test_local_payment_unlock_and_reservation(payment_deal, monkeypatch):
    client, connection, identity, settings, seller, buyer, outsider, deal, listing = payment_deal
    base = f"/api/v1/deals/{deal}"
    simulate = f"{base}/payments/simulate"
    identity["phone"] = buyer
    assert client.get(f"{base}/contact").status_code == 403
    settings.payment_mode = "disabled"
    assert client.post(simulate).status_code == 404
    settings.payment_mode = "local_test"
    first = client.post(simulate).json()
    assert first["buyer_status"] == "PAID" and first["seller_status"] == "UNPAID"
    assert first["unlocked_at"] is None and not first["can_checkout"]
    assert client.post(simulate).json() == first
    assert client.get(f"{base}/contact").status_code == 403
    assert client.get(f"/api/v1/properties/{listing}").status_code == 200

    identity["phone"] = outsider
    assert client.post(simulate).status_code == 404
    assert client.get(f"{base}/contact").status_code == 404
    identity["phone"] = seller
    second = client.post(simulate).json()
    assert second["buyer_status"] == second["seller_status"] == "PAID"
    assert second["unlocked_at"] and client.post(simulate).json() == second
    assert connection.scalar(text("SELECT count(*) FROM commission_payments")) == 2
    assert connection.scalar(text("SELECT count(*) FROM contact_unlocks")) == 1
    contact = client.get(f"{base}/contact")
    assert contact.status_code == 200 and contact.headers["Cache-Control"] == "no-store"
    assert contact.json()["mobile"] == buyer.mobile
    assert contact.json()["exact_location"] == listing_payload()["exact_location"]
    assert contact.json()["boundary"] == listing_payload()["boundary"]
    assert client.get(f"/api/v1/properties/{listing}").status_code == 404
    assert client.get(f"/api/v1/seller/properties/{listing}").json()["status"] == "Reserved"

    identity["phone"] = buyer
    assert client.get(f"{base}/contact").json()["mobile"] == seller.mobile
    monkeypatch.delenv("FIREBASE_AUTH_EMULATOR_HOST")
    assert client.get(f"{base}/contact").status_code == 403
    identity["phone"] = outsider
    assert client.get(f"/api/v1/interest-requests/by-property/{listing}").json()["latest"]["status"] == "Closed"


@pytest.mark.parametrize("before_second_capture", ["valid", "first_payment_refunded", "listing_withdrawn"])
def test_razorpay_verifies_capture_retries_orders_and_deduplicates_webhooks(
    payment_deal, monkeypatch, before_second_capture,
):
    import hmac

    import httpx

    client, connection, identity, settings, seller, buyer, _, deal, listing = payment_deal
    settings.payment_mode = "razorpay_test"
    endpoint = f"/api/v1/deals/{deal}/payments"
    webhook = "/api/v1/payments/razorpay/webhook"
    orders = {}
    captures = {}
    provider_reads = []

    def gateway(method, url, **options):
        assert url.startswith("https://api.razorpay.com/v1/")
        assert options["auth"] == ("rzp_test_example", "checkout-test")
        if method == "GET" and url.endswith("/orders"):
            body = {"items": [row for row in orders.values() if row["receipt"] == options["params"]["receipt"]]}
        elif method == "POST" and url.endswith("/orders"):
            form = options["json"]
            assert form["amount"] == 100000 and form["partial_payment"] is False
            order_id = f"order_Example{len(orders)}"
            body = {"id": order_id, **form}
            orders[order_id] = body
            if len(orders) == 1:
                raise httpx.ReadTimeout("Lost order response")
        elif url.endswith("/payments"):
            body = {"items": list(captures.values())}
        else:
            payment_id = url.rsplit("/", 1)[1]
            provider_reads.append(payment_id)
            body = captures[payment_id]
        return httpx.Response(200, json=body, request=httpx.Request(method, url))

    monkeypatch.setattr(httpx, "request", gateway)

    def signature(key, value):
        return hmac.digest(key.encode(), value, "sha256").hex()

    def send_webhook(event_id, payment, *, secret="hook-test"):
        data = json.dumps({"event": "payment.captured", "payload": {"payment": {"entity": payment}}}).encode()
        return client.post(webhook, content=data, headers={
            "X-Razorpay-Event-Id": event_id, "X-Razorpay-Signature": signature(secret, data),
        })

    def put_payment(payment_id, order_id, *, status="captured", amount=100000, refunded=0):
        captures[payment_id] = {
            "id": payment_id, "order_id": order_id, "amount": amount, "currency": "INR",
            "status": status, "captured": status == "captured", "amount_refunded": refunded,
        }
        return captures[payment_id]

    identity["phone"] = buyer
    assert client.post(f"{endpoint}/simulate").status_code == 404
    assert client.post(f"{endpoint}/order").status_code == 502
    buyer_order = client.post(f"{endpoint}/order").json()
    assert client.post(f"{endpoint}/order").json() == buyer_order and len(orders) == 1
    buyer_payment = put_payment("pay_ExampleBuyer", buyer_order["order_id"], status="authorized")
    proof = {
        "razorpay_order_id": buyer_order["order_id"], "razorpay_payment_id": buyer_payment["id"],
        "razorpay_signature": "0" * 64,
    }
    assert client.post(f"{endpoint}/verify", json=proof).status_code == 422
    proof["razorpay_signature"] = signature("checkout-test", f"{buyer_order['order_id']}|{buyer_payment['id']}".encode())
    assert client.post(f"{endpoint}/verify", json=proof).json()["buyer_status"] == "PROCESSING"
    assert client.get(f"/api/v1/deals/{deal}/contact").status_code == 403
    buyer_payment.update(status="captured", captured=True)
    assert client.post(f"{endpoint}/refresh").json()["buyer_status"] == "PAID"

    identity["phone"] = seller
    seller_order = client.post(f"{endpoint}/order").json()
    assert len(orders) == 2 and buyer_order["order_id"] != seller_order["order_id"]
    seller_payment = put_payment("pay_ExampleSeller", seller_order["order_id"], amount=1)
    assert send_webhook("event-bad-signature", seller_payment, secret="wrong").status_code == 401
    assert send_webhook("event-wrong-amount", seller_payment).status_code == 422
    assert client.get(f"/api/v1/deals/{deal}/contact").status_code == 403
    seller_payment["amount"] = 100000
    if before_second_capture == "first_payment_refunded":
        buyer_payment.update(status="refunded", amount_refunded=100000)
    if before_second_capture == "listing_withdrawn":
        assert client.patch(f"/api/v1/seller/properties/{listing}/status", json={"status": "Withdrawn"}).status_code == 204
    assert send_webhook("event-captured", seller_payment).status_code == 204
    read_count = len(provider_reads)
    assert send_webhook("event-captured", seller_payment).status_code == 204
    assert send_webhook("event-captured-replay", seller_payment).status_code == 204
    assert len(provider_reads) == read_count
    state = client.get(endpoint).json()
    assert state["seller_status"] == "PAID"
    if before_second_capture == "valid":
        assert state["unlocked_at"] and state["buyer_status"] == "PAID"
        assert connection.scalar(text("SELECT count(*) FROM contact_unlocks")) == 1
    else:
        assert state["unlocked_at"] is None
        assert state["buyer_status"] == ("REFUNDED" if before_second_capture == "first_payment_refunded" else "PAID")
        assert connection.scalar(text("SELECT count(*) FROM contact_unlocks")) == 0
        assert client.get(f"/api/v1/deals/{deal}/contact").status_code == 403
