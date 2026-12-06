from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import func, insert, select, text, update

from app.availability.repository import process_due
from app.config import Settings
from app.models import interest_notifications, properties
from test_seller import complete_profile, listing_payload, payment_deal, preview, save


def publish(client):
    complete_profile(client)
    property_id = str(uuid4())
    path = f"/api/v1/seller/properties/{property_id}"
    assert save(client, "POST", path, listing_payload()).status_code == 201
    return property_id, path


def age_listing(db, property_id, days):
    db.execute(update(properties).where(properties.c.id == property_id).values(
        availability_checked_at=func.now() - timedelta(days=days),
    ))
    db.commit()


def inbox(client):
    return client.get("/api/v1/notifications").json()["items"]


def reply(client, notice, answer):
    return client.post(f"/api/v1/notifications/{notice}/availability", json={"answer": answer})


def test_schedule_repeat_hide_and_restore(preview):
    client, db, _ = preview
    property_id, path = publish(client)
    settings = Settings(availability_active_days=4, availability_repeat_days=2, availability_grace_days=3)
    assert process_due(db, settings) == 0
    age_listing(db, property_id, 5)
    assert process_due(db, settings) == 1
    assert process_due(db, settings) == 0
    notice, = inbox(client)
    info = notice["availability"]
    assert (info["district"], info["area"], info["unit"], info["reminder_count"]) == ("Ramgarh", 10, "Dismil", 1)
    assert info["status"] == "Available" and not info["closed"]
    assert client.post(f"{path}/availability-check").json()["id"] == notice["id"]
    assert client.patch("/api/v1/notifications/read-all").status_code == 204
    assert client.get("/api/v1/notifications/unread-count").json()["count"] == 0

    def age_notice(first, latest):
        db.execute(update(interest_notifications).where(interest_notifications.c.id == notice["id"]).values(
            created_at=func.now() - timedelta(days=first), last_reminded_at=func.now() - timedelta(days=latest),
        ))
        db.commit()

    age_notice(2.5, 2.5)
    assert process_due(db, settings) == 1
    assert client.get(f"/api/v1/properties/{property_id}").status_code == 200
    assert inbox(client)[0]["availability"]["reminder_count"] == 2
    age_notice(4, 0.5)
    assert process_due(db, settings) == 1
    assert client.get(f"/api/v1/properties/{property_id}").status_code == 404
    assert client.get(path).json()["status"] == "Awaiting Confirmation"
    assert client.get("/api/v1/notifications/unread-count").json()["count"] == 1
    age_notice(7, 3)
    assert process_due(db, settings) == 1
    assert len(inbox(client)) == 1 and inbox(client)[0]["availability"]["reminder_count"] == 4
    result = reply(client, notice["id"], "available").json()
    assert result["read"] and result["availability"]["closed"]
    assert reply(client, notice["id"], "available").json() == result
    assert reply(client, notice["id"], "sold").status_code == 409
    assert client.get(f"/api/v1/properties/{property_id}").status_code == 200
    assert process_due(db, settings) == 0
    history = client.get(f"{path}/availability-history").json()
    assert [(x["previous_status"], x["status"]) for x in history] == [
        ("Awaiting Confirmation", "Available"), ("Available", "Awaiting Confirmation"), (None, "Available"),
    ]
    assert history[0]["reason"] == "answer_available"
    age_listing(db, property_id, 5)
    process_due(db, settings)
    assert inbox(client)[0]["id"] != notice["id"]


def test_seller_progress_then_explicit_sale_and_authorization(preview):
    from app.accounts.security import FirebaseIdentity

    client, db, identity = preview
    property_id, path = publish(client)
    seller = identity["phone"]
    notice = client.post(f"{path}/availability-check").json()["id"]
    identity["phone"] = FirebaseIdentity("unrelated", "+916000000099")
    complete_profile(client)
    assert client.post(f"{path}/availability-check").status_code == 404
    assert client.get(f"{path}/availability-history").status_code == 404
    assert reply(client, notice, "sold").status_code == 404
    assert not inbox(client)
    pending = client.post("/api/v1/interest-requests", json={"property_id":property_id,"submission_key":str(uuid4())}).json()
    identity["phone"] = seller
    assert reply(client, notice, "in_progress").json()["availability"]["resulting_status"] == "Reserved"
    assert client.get(f"/api/v1/properties/{property_id}").status_code == 404
    assert db.scalar(text("SELECT status FROM interest_requests WHERE id=:id"), {"id":pending["id"]}) == "Closed"
    settings = Settings(availability_reserved_days=2)
    age_listing(db, property_id, 3)
    assert process_due(db, settings) == 1
    new_notice = inbox(client)[0]["id"]
    assert reply(client, new_notice, "available").json()["availability"]["status"] == "Available"
    ready = client.post(f"{path}/availability-check").json()["id"]
    assert reply(client, ready, "sold").json()["availability"]["status"] == "Sold"
    age_listing(db, property_id, 400)
    assert process_due(db, settings) == 0
    assert client.get(path).json()["status"] == "Sold"
    assert client.post(f"{path}/availability-check").status_code == 409
    assert client.get(f"/api/v1/properties/{property_id}").status_code == 404


def test_retired_notices_and_excluded_listings(preview):
    client, db, _ = preview
    property_id, path = publish(client)
    notice = client.post(f"{path}/availability-check").json()["id"]
    assert client.patch(f"{path}/status", json={"status": "Withdrawn"}).status_code == 204
    assert reply(client, notice, "available").status_code == 409
    assert inbox(client)[0]["availability"]["closed"] and inbox(client)[0]["read"]
    age_listing(db, property_id, 400)
    draft = str(uuid4())
    assert save(client, "POST", f"/api/v1/seller/properties/{draft}", listing_payload(status="Draft")).status_code == 201
    age_listing(db, draft, 400)
    # Catalog sample properties have no seller account.
    db.execute(update(properties).where(properties.c.id == property_id).values(owner_id=None, status="Available"))
    db.commit()
    assert process_due(db, Settings()) == 0


def test_active_deal_and_refund_restrictions(payment_deal):
    client, db, identity, _, seller, buyer, _, deal, property_id = payment_deal
    path = f"/api/v1/seller/properties/{property_id}"
    base = f"/api/v1/deals/{deal}"
    notice = client.post(f"{path}/availability-check").json()["id"]
    assert reply(client, notice, "in_progress").json()["availability"]["status"] == "Negotiating"
    assert client.get(path).json()["status"] == "Negotiating"
    for person in (buyer, seller):
        identity["phone"] = person
        assert client.post(f"{base}/payments/simulate").status_code == 200
    assert client.get(f"{base}/contact").status_code == 200
    check = client.post(f"{path}/availability-check").json()
    assert check["deal_id"] == deal
    result = reply(client, check["id"], "available").json()["availability"]
    assert result["answer"] == "available" and result["resulting_status"] == "Reserved"
    assert client.get(f"/api/v1/properties/{property_id}").status_code == 404
    last = client.post(f"{path}/availability-check").json()["id"]
    for person in (buyer, seller):
        identity["phone"] = person
        assert client.post(f"{base}/refunds", json={"action": "ticket"}).status_code == 200
    assert reply(client, last, "available").status_code == 409
    assert client.get(path).json()["status"] == "Inactive"
    assert client.patch(f"{path}/status", json={"status": "Available"}).status_code == 204
    assert client.get(f"/api/v1/properties/{property_id}").status_code == 200
