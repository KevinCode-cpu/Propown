from uuid import uuid4

from sqlalchemy import text

from app.accounts.security import FirebaseIdentity
from test_seller import complete_profile, listing_payload, payment_deal, preview, save


def add_admin(client, db, identity):
    identity["phone"] = FirebaseIdentity("administration-test", "+916000000021")
    account = complete_profile(client)
    assert account["is_admin"] is False
    db.execute(text("INSERT INTO user_roles (user_id, role) VALUES (:id,'admin')"), {"id": account["id"]})
    db.commit()
    assert client.get("/api/v1/users/me").json()["is_admin"] is True
    return identity["phone"], account["id"]


def test_admin_listing_visibility_duplicate_review_and_suspension(preview):
    client, db, identity = preview
    seller = identity["phone"]
    seller_id = complete_profile(client)["id"]
    listing, duplicate = str(uuid4()), str(uuid4())
    for identifier in (listing, duplicate):
        assert save(client, "POST", f"/api/v1/seller/properties/{identifier}", listing_payload()).status_code == 201
    assert client.get("/api/v1/admin/overview").status_code == 403
    assert client.put("/api/v1/users/me", json={"is_admin": True}).status_code == 422
    assert client.post(f"/api/v1/properties/{listing}/reports", json={"category":"other","details":"Own listing"}).status_code == 403

    identity["phone"] = FirebaseIdentity("listing-reporter", "+916000000022")
    complete_profile(client)
    reporter = identity["phone"]
    payload = {"category":"duplicate","details":"Boundary resembles another available property."}
    first = client.post(f"/api/v1/properties/{listing}/reports", json=payload)
    assert first.status_code == 200 and first.headers["cache-control"] == "no-store"
    assert client.post(f"/api/v1/properties/{listing}/reports", json=payload).json() == first.json()
    assert client.patch(f"/api/v1/admin/listings/{listing}", json={"hidden":True,"reason":"Duplicate investigation"}).status_code == 403
    admin, admin_id = add_admin(client, db, identity)
    endpoint = f"/api/v1/admin/listings/{listing}"
    review = client.get(endpoint)
    assert review.status_code == 200
    assert "exact_location" not in review.text
    assert [(p["id"], float(p["overlap"])) for p in review.json()["duplicates"]] == [(duplicate, 1.0)]
    assert client.get("/api/v1/admin/overview").json()["pending_reports"] == 1
    assert len(client.get("/api/v1/admin/records/reports").json()["items"]) == 1
    hide = {"hidden":True,"reason":"Duplicate listing investigation"}
    assert client.patch(endpoint, json=hide).status_code == 204
    assert client.patch(endpoint, json=hide).status_code == 204
    identity["phone"] = seller
    assert client.get(f"/api/v1/seller/properties/{listing}").json()["admin_hidden"]
    assert client.patch(f"/api/v1/seller/properties/{listing}/status", json={"status":"Available"}).status_code == 204
    assert client.get(f"/api/v1/properties/{listing}").status_code == 404
    identity["phone"] = reporter
    assert client.post("/api/v1/interest-requests", json={
        "property_id": listing, "submission_key": str(uuid4()),
    }).status_code == 409
    identity["phone"] = admin
    assert client.patch(endpoint,json={"hidden":False,"reason":"Completed duplicate review"}).status_code == 204
    assert client.get(f"/api/v1/properties/{listing}").status_code == 200
    assert client.patch(f"/api/v1/admin/users/{admin_id}",json={"active":False,"reason":"Administrator test"}).status_code == 409
    assert client.patch(f"/api/v1/admin/users/{seller_id}",json={"active":False,"reason":"Account review"}).status_code == 204
    assert client.get(f"/api/v1/properties/{listing}").status_code == 404
    assert client.get("/api/v1/properties").json()["total"] == 0
    identity["phone"] = seller
    assert client.get("/api/v1/users/me").status_code == 403
    assert client.get("/api/v1/seller/properties").status_code == 403
    identity["phone"] = admin
    assert client.patch(f"/api/v1/admin/users/{seller_id}",json={"active":True,"reason":"Account review complete"}).status_code == 204
    assert client.get(f"/api/v1/properties/{listing}").status_code == 200
    case = f"/api/v1/admin/cases/reports/{first.json()['id']}"
    assert client.patch(case, json={"state":"In review","expected_state":"Open","reason":"Looking into boundaries"}).status_code == 204
    assert client.patch(case, json={"state":"Resolved","expected_state":"Open","reason":"Outdated case view"}).status_code == 409
    assert client.patch(case, json={"state":"Resolved","expected_state":"In review","reason":"Case reviewed"}).status_code == 204
    assert client.get("/api/v1/admin/overview").json()["pending_reports"] == 0
    audit = client.get("/api/v1/admin/records/audit").json()["items"]
    assert [item["action"] for item in audit].count("hide_listing") == 1
    assert all(row["actor_id"] == admin_id for row in audit)


def test_reported_chat_evidence_and_blocked_attempt_metadata(payment_deal):
    client, db, identity, _, seller, buyer, outsider, deal, _ = payment_deal
    thread_id = client.get(f"/api/v1/deals/{deal}").json()["conversation_id"]
    thread = f"/api/v1/conversations/{thread_id}"
    send = {"submission_key":str(uuid4()),"text":"Call me at 9876543210"}
    for _ in range(2):
        assert client.post(f"{thread}/messages",json=send).status_code == 422
    assert db.scalar(text("SELECT count(*) FROM moderation_events")) == 1
    assert db.scalar(text("SELECT count(*) FROM messages")) == 0
    post = client.post(f"{thread}/messages",json={"submission_key":str(uuid4()),"text":"The land is available."}).json()
    category = {"category":"other","details":"Please review this message.","message_id":post["id"]}
    assert client.post(f"{thread}/reports",json=category).status_code == 404
    identity["phone"] = outsider
    assert client.post(f"{thread}/reports",json=category).status_code == 404
    identity["phone"] = buyer
    report = client.post(f"{thread}/reports",json=category).json()
    path = f"/api/v1/admin/reports/{report['id']}/message"
    assert client.get(path).status_code == 403
    admin, _ = add_admin(client, db, identity)
    moderation = client.get("/api/v1/admin/records/moderation").json()["items"]
    assert len(moderation) == 1 and moderation[0]["event"] == "contact_sharing"
    assert "text" not in moderation[0] and "9876543210" not in str(moderation)
    assert client.get(path).json()["text"] == post["text"]
    assert client.patch(path,json={"reason":"Evidence reviewed"}).status_code == 204
    assert client.patch(path,json={"reason":"Retried action"}).status_code == 204
    identity["phone"] = buyer
    response = client.get(f"{thread}/messages")
    assert response.json()["items"][0]["text"] == "Message removed by moderation."
    identity["phone"] = admin
    actions = [item["action"] for item in client.get("/api/v1/admin/records/audit").json()["items"]]
    assert actions.count("hide_reported_message") == 1 and "view_reported_message" in actions


def test_dispute_party_privacy_and_financial_tracking(payment_deal):
    client, db, identity, _, seller, buyer, outsider, deal, _ = payment_deal
    base = f"/api/v1/deals/{deal}"
    identity["phone"] = outsider
    assert client.post(f"{base}/disputes",json={"details":"Check the deal."}).status_code == 404
    assert client.get(f"{base}/disputes").status_code == 404
    identity["phone"] = buyer
    dispute = client.post(f"{base}/disputes",json={"details":"Please review my commission."}).json()
    assert client.post(f"{base}/disputes",json={"details":"Retried submission."}).json() == dispute
    client.post(f"{base}/payments/simulate").raise_for_status()
    identity["phone"] = seller
    assert client.get(f"{base}/disputes").json() == []
    client.post(f"{base}/payments/simulate").raise_for_status()
    for person in (buyer, seller):
        identity["phone"] = person
        client.post(f"{base}/refunds",json={"action":"ticket"}).raise_for_status()
    admin,_ = add_admin(client, db, identity)
    details = client.get(f"/api/v1/admin/deals/{deal}").json()
    assert len(details["payments"]) == len(details["tickets"]) == 2
    assert details["payments"][0]["refund_paise"] == 90000
    assert details["disputes"][0]["id"] == dispute["id"]
    assert client.get("/api/v1/admin/overview").json()["finance"] == [
        {"provider":"local_test","gross_paise":"200000","refunded_paise":"180000","deductions_paise":"20000"},
    ]
    assert client.patch(f"/api/v1/admin/cases/disputes/{dispute['id']}",json={
        "state":"Resolved","expected_state":"Open","reason":"Reconciled against both refund records",
    }).status_code == 204
    identity["phone"] = buyer
    assert client.get(f"{base}/disputes").json() == [{"id":dispute["id"],"state":"Resolved"}]
