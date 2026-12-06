import hashlib
import hmac
import json
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import text

from app.config import Settings
from app.payments.gateway import payment_provider
from app.refunds.worker import process_due
from test_seller import payment_deal, preview  # shared authenticated database fixtures


@pytest.mark.parametrize("paid", [0, 1, 2])
def test_participant_refund_rules(payment_deal, paid):
    client, db, identity, _, seller, buyer, outsider, deal, listing = payment_deal
    base = f"/api/v1/deals/{deal}"
    url = f"{base}/refunds"
    thread = client.get(base).json()["conversation_id"]
    identity["phone"] = outsider
    assert client.get(url).status_code == 404
    assert client.post(url, json={"action": "cancel"}).status_code == 404
    for person in [buyer, seller][:paid]:
        identity["phone"] = person
        assert client.post(f"{base}/payments/simulate").status_code == 200
    identity["phone"] = buyer
    action = "ticket" if paid == 2 else "cancel"
    assert client.post(url, json={"action": action, "party": "seller"}).status_code == 422
    assert client.get(url).json()["action"] == action
    if paid == 2:
        assert client.post(url, json={"action": "cancel"}).status_code == 409
        result = client.post(url, json={"action": action}).json()
        assert result["state"] == "AWAITING_OTHER_PARTY" and result["own_refund"] is None
        assert client.post(url, json={"action": action}).json() == result
        assert client.get(f"{base}/contact").status_code == 200
        assert db.scalar(text("SELECT count(*) FROM commission_refunds")) == 0
        identity["phone"] = seller
        notice = next(n for n in client.get("/api/v1/notifications").json()["items"] if n["event"] == "RefundTicket")
        assert notice["deal_id"] == deal
    else:
        identity["phone"] = seller
    result = client.post(url, json={"action": action}).json()
    assert result["state"] == "CANCELLED"
    assert client.get(base).json()["resolution"] == "CANCELLED"
    assert client.post(url, json={"action": action}).json() == result
    identity["phone"] = buyer
    refund = client.get(url).json()["own_refund"]
    if paid:
        assert refund["status"] == "PROCESSED"
        assert refund["amount_paise"] == (90000 if paid == 2 else 100000)
        assert refund["amount_paise"] + refund["deduction_paise"] == refund["original_paise"] == 100000
    else:
        assert refund is None
    assert db.scalar(text("SELECT count(*) FROM commission_refunds")) == paid
    assert db.scalar(text("SELECT count(*) FROM active_deal_listings")) == 0
    assert db.scalar(text("SELECT count(*) FROM deals")) == 1
    assert client.get(f"{base}/contact").status_code == 403
    assert client.post(f"{base}/payments/simulate").status_code == 409
    messages = f"/api/v1/conversations/{thread}/messages"
    assert client.get(messages).json()["closed"]
    assert client.post(messages, json={"submission_key": str(uuid4()), "text": "Is it available?"}).status_code == 409
    identity["phone"] = seller
    state = client.get(f"/api/v1/seller/properties/{listing}").json()["status"]
    assert state == ("Inactive" if paid == 2 else "Available")
    if paid == 2:
        assert client.patch(f"/api/v1/seller/properties/{listing}/status", json={"status": "Available"}).status_code == 204
    identity["phone"] = buyer
    assert client.post("/api/v1/interest-requests", json={"property_id": listing, "submission_key": str(uuid4())}).status_code < 300


def test_review_policy_and_deadline(payment_deal):
    client, db, identity, settings, seller, buyer, _, deal, listing = payment_deal
    base = f"/api/v1/deals/{deal}"
    for person in (buyer, seller):
        identity["phone"] = person
        client.post(f"{base}/payments/simulate").raise_for_status()
    settings.refund_deadline_days = 1
    db.execute(text("UPDATE contact_unlocks SET unlocked_at = now() - interval '2 days'"))
    db.commit()
    assert client.get(f"{base}/refunds").json()["action"] == "review"
    assert client.post(f"{base}/refunds", json={"action": "ticket"}).status_code == 409
    assert client.post(f"{base}/refunds", json={"action": "review"}).json()["state"] == "REVIEW"
    assert db.scalar(text("SELECT count(*) FROM commission_refunds")) == 0
    assert client.get(f"{base}/contact").status_code == 200


def test_both_captured_without_disclosure_requires_review(payment_deal):
    client, db, _, _, _, _, _, deal, _ = payment_deal
    for party in ("buyer", "seller"):
        db.execute(text("""INSERT INTO commission_payments
            (deal_id, party, provider, order_id, payment_id, amount_paise, status, verified_at)
            VALUES (:deal,:party,'local_test',:oid,:pid,100000,'PAID',now())"""),
            dict(deal=deal, party=party, oid="order_" + party, pid="pay_" + party))
    db.commit()
    url = f"/api/v1/deals/{deal}/refunds"
    assert client.get(url).json()["action"] == "review"
    assert client.post(url, json={"action": "review"}).json()["state"] == "REVIEW"
    assert client.get(f"/api/v1/deals/{deal}/contact").status_code == 403
    assert db.scalar(text("SELECT count(*) FROM commission_refunds")) == 0


@pytest.mark.parametrize("result", ["processed", "failed", "wrong_amount"])
def test_late_gateway_capture_and_refund_recovery(payment_deal, monkeypatch, result):
    client, db, _, settings, _, _, _, deal, _ = payment_deal
    settings.payment_mode = "razorpay_test"
    base = f"/api/v1/deals/{deal}"
    capture = dict(id="pay_Late", order_id="order_Late", amount=100000, currency="INR",
                   amount_refunded=0, status="captured", captured=True)
    remote = []
    requests = []

    def transport(method, url, **options):
        if url.endswith("/orders") and method == "GET":
            body = {"items": []}
        elif url.endswith("/orders"):
            body = {"id": "order_Late", **options["json"]}
        elif url.endswith("/order_Late/payments"):
            body = {"items": []}
        elif url.endswith("/payments/pay_Late"):
            body = capture
        elif url.endswith("/payments/pay_Late/refunds"):
            body = {"items": remote}
        elif url.endswith("/payments/pay_Late/refund"):
            form = options["json"]
            assert options["headers"]["X-Refund-Idempotency"] == form["receipt"]
            requests.append(form)
            remote.append(dict(id="rfnd_Example", payment_id="pay_Late", status="pending", currency="INR", **form))
            raise httpx.ReadTimeout("lost response after refund creation")
        else:
            assert url.endswith("/refunds/rfnd_Example")
            body = remote[0]
        return httpx.Response(200, json=body, request=httpx.Request(method, url))

    def webhook(event):
        payload = {"payment": {"entity": capture}}
        if event.startswith("refund."):
            payload["refund"] = {"entity": remote[0]}
        raw = json.dumps({"event": event, "payload": payload}).encode()
        return client.post("/api/v1/payments/razorpay/webhook", content=raw, headers={
            "X-Razorpay-Signature": hmac.new(b"hook-test", raw, hashlib.sha256).hexdigest(),
            "X-Razorpay-Event-Id": event.replace(".", "-"),
        })

    monkeypatch.setattr(httpx, "request", transport)
    client.post(f"{base}/payments/order").raise_for_status()
    assert client.post(f"{base}/refunds", json={"action": "cancel"}).json()["state"] == "CANCELLED"
    assert webhook("payment.captured").status_code == 204
    assert webhook("payment.captured").status_code == 204
    assert db.scalar(text("SELECT count(*) FROM commission_refunds")) == 1
    process_due(db, settings)
    assert client.get(f"{base}/refunds").json()["own_refund"]["status"] == "QUEUED"
    db.execute(text("UPDATE commission_refunds SET next_check = now()"))
    db.commit()
    process_due(db, settings)
    assert client.get(f"{base}/refunds").json()["own_refund"]["status"] == "PENDING"
    remote[0]["status"] = "failed" if result == "failed" else "processed"
    if result == "wrong_amount":
        remote[0]["amount"] -= 1
    assert webhook("refund." + remote[0]["status"]).status_code == 204
    assert webhook("refund." + remote[0]["status"]).status_code == 204
    summary = client.get(f"{base}/refunds").json()["own_refund"]
    assert summary["status"] == ("REVIEW" if result == "wrong_amount" else result.upper())
    assert len(requests) == 1 and requests[0]["amount"] == 100000
    assert client.get(f"{base}/contact").status_code == 403


def test_cancellation_races_payment_and_mutual_tickets(payment_deal):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from types import SimpleNamespace
    from uuid import UUID

    from fastapi import HTTPException
    from app.payments.router import simulate
    from app.refunds.router import RequestRefund, submit

    client, db, identity, settings, seller, buyer, _, deal, _ = payment_deal
    identity["phone"] = buyer
    client.post(f"/api/v1/deals/{deal}/payments/simulate").raise_for_status()
    accounts = {uid: SimpleNamespace(id=account_id) for uid, account_id in db.execute(text("SELECT firebase_uid,id FROM users"))}
    # Independent sessions need a shared schema. Copy only this test's isolated fixture rows.
    schema = "refund_test_" + uuid4().hex
    tables = db.scalars(text("SELECT relname FROM pg_class WHERE relnamespace=pg_my_temp_schema() AND relkind='r'")).all()
    db.execute(text(f"CREATE SCHEMA {schema}"))
    for table in tables:
        db.execute(text(f'CREATE TABLE {schema}."{table}" (LIKE pg_temp."{table}" INCLUDING ALL)'))
        columns = db.scalar(text("""SELECT string_agg(quote_ident(attname), ',' ORDER BY attnum)
            FROM pg_attribute WHERE attrelid = to_regclass(:tbl) AND attnum > 0
            AND NOT attisdropped AND attgenerated = ''"""), {"tbl": "pg_temp." + table})
        db.execute(text(f'INSERT INTO {schema}."{table}" ({columns}) OVERRIDING SYSTEM VALUE '
                        f'SELECT {columns} FROM pg_temp."{table}"'))
    db.execute(text(f"""SELECT setval(pg_get_serial_sequence('{schema}.property_status_history', 'id'), max(id))
        FROM {schema}.property_status_history HAVING count(*) > 0"""))
    db.commit()

    def race(actions):
        barrier = Barrier(2, timeout=10)
        def call(item):
            action, who = item
            with db.engine.connect() as session:
                # Route functions commit and read again. Keep the test namespace across commits.
                session.execute(text(f"SET search_path TO {schema}, public"))
                try:
                    barrier.wait()
                    account = accounts[who.uid]
                    if action == "pay":
                        return simulate(UUID(deal), account, session, settings).model_dump()
                    return submit(UUID(deal), RequestRefund(action=action), account, session, settings).model_dump()
                except HTTPException as error:
                    return error.status_code
                finally:
                    session.rollback()
                    session.execute(text("RESET search_path"))
                    session.commit()
        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(call, actions))

    try:
        cancelled, paid = race([("cancel", buyer), ("pay", seller)])
        if cancelled == 409:
            assert paid["unlocked_at"]
            results = race([("ticket", buyer), ("ticket", seller)])
            assert all(row["state"] in ("AWAITING_OTHER_PARTY", "CANCELLED") for row in results)
            assert any(row["state"] == "CANCELLED" for row in results)
            assert db.scalar(text(f"SELECT count(*) FROM {schema}.refund_tickets")) == 2
            expected = [90000, 90000]
        else:
            assert cancelled["state"] == "CANCELLED" and paid == 409
            expected = [100000]
        assert db.scalars(text(f"SELECT amount_paise FROM {schema}.commission_refunds ORDER BY id")).all() == expected
        assert db.scalar(text(f"SELECT count(*) FROM {schema}.active_deal_listings")) == 0
    finally:
        db.rollback()
        for table in tables:
            db.execute(text(f'DROP TABLE {schema}."{table}"'))
        db.execute(text(f"DROP SCHEMA {schema}"))
        db.commit()


def test_live_mode_isolated_from_simulator(monkeypatch):
    settings = Settings(payment_mode="razorpay_live", firebase_project_id="propown-production",
                        razorpay_key_id="rzp_live_fixture", razorpay_key_secret="fixture", razorpay_webhook_secret="fixture")
    monkeypatch.delenv("FIREBASE_AUTH_EMULATOR_HOST", raising=False)
    assert payment_provider(settings) == "razorpay_live"
    for field, value in (("allow_firebase_emulator", True), ("firebase_project_id","demo-propown"),
                         ("razorpay_key_id","rzp_test_fixture"), ("razorpay_webhook_secret",None)):
        assert payment_provider(settings.model_copy(update={field:value})) == "disabled"
    monkeypatch.setenv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")
    assert payment_provider(settings) == "disabled"
