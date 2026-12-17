from base64 import b64encode
from importlib import import_module
from io import BytesIO

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import HTTPException
from PIL import Image
from pydantic import SecretStr
from sqlalchemy import text

from app.config import Settings
from app.payments.gateway import payment_provider, require_checkout
from test_admin import add_admin
from test_seller import payment_deal, preview


def configured_qr():
    image = BytesIO()
    Image.new("RGB", (80, 80), "white").save(image, "PNG")
    return SecretStr(b64encode(image.getvalue()).decode("ascii"))


def manual_mode(settings, monkeypatch):
    monkeypatch.delenv("FIREBASE_AUTH_EMULATOR_HOST", raising=False)
    settings.firebase_project_id = "propown-test-config"
    settings.allow_firebase_emulator = False
    settings.payment_mode = "manual_upi"
    settings.upi_payee_id = "propown-test@bank"
    settings.upi_qr_png_base64 = configured_qr()


def test_manual_upi_requires_receiving_account_and_png(monkeypatch):
    settings = Settings()
    manual_mode(settings, monkeypatch)
    assert payment_provider(settings) == "manual_upi"
    settings.upi_payee_id = "invalid"
    assert payment_provider(settings) == "disabled"
    settings.upi_payee_id = "propown-test@bank"
    settings.upi_qr_png_base64 = SecretStr("bm90IGFuIGltYWdl")
    assert payment_provider(settings) == "disabled"


def test_commission_pause_preserves_the_provider_for_existing_payments(monkeypatch):
    settings = Settings(commission_checkout_paused=True)
    manual_mode(settings, monkeypatch)
    with pytest.raises(HTTPException) as error:
        require_checkout(settings)
    assert error.value.status_code == 409
    assert payment_provider(settings) == "manual_upi"


@pytest.fixture
def upi_deal(payment_deal, monkeypatch):
    _, db, _, settings, *_ = payment_deal
    assert db.scalar(text("SELECT relpersistence FROM pg_class WHERE oid = 'commission_payments'::regclass")) == "t"
    assert db.scalar(text("SELECT relpersistence FROM pg_class WHERE oid = 'contact_unlocks'::regclass")) == "t"
    if not db.scalar(text("""
        SELECT 1 FROM pg_attribute WHERE attrelid = 'commission_payments'::regclass
        AND attname = 'bank_reference' AND NOT attisdropped
    """)):
        with Operations.context(MigrationContext.configure(db)):
            import_module("migrations.versions.0014_manual_upi").upgrade()
    db.commit()
    manual_mode(settings, monkeypatch)
    return payment_deal


def test_manual_upi_both_participants_must_be_verified(upi_deal):
    client, db, identity, settings, seller, buyer, outsider, deal, _ = upi_deal
    admin, _ = add_admin(client, db, identity)
    deal_url = f"/api/v1/deals/{deal}"
    base = f"{deal_url}/payments/upi"
    admin_base = f"/api/v1/admin/deals/{deal}/upi"
    reference = "123456789012"
    verify = {"reference": reference, "decision": "verify", "reason": "Matched exact bank credit"}

    identity["phone"] = outsider
    assert client.post(f"{base}/start").status_code == 404
    identity["phone"] = buyer
    assert client.post(f"{base}/reference", json={"reference": reference}).status_code == 409
    instructions = client.post(f"{base}/start").json()
    assert instructions["payee_id"] == settings.upi_payee_id and instructions["amount_paise"] == 100_000
    body = {"reference": reference}
    for _ in range(2):
        submitted = client.post(f"{base}/reference", json=body)
        assert submitted.status_code == 200 and submitted.json()["buyer_status"] == "PROCESSING"
        assert submitted.json()["can_checkout"] is False
    assert client.get(f"{deal_url}/contact").status_code == 403
    assert client.patch(f"{admin_base}/buyer/receipt", json=verify).status_code == 403

    identity["phone"] = seller
    status = client.get(f"{deal_url}/payments").json()
    assert status["own_bank_reference"] is None and "payee_id" not in status
    assert client.post(f"{base}/start").status_code == 200
    assert client.post(f"{base}/reference", json=body).status_code == 200

    settings.commission_checkout_paused = True
    assert client.post(f"{base}/start").status_code == 409
    assert client.post(f"{deal_url}/payments/order").status_code == 409
    assert client.get(f"{deal_url}/payments").json()["can_checkout"] is False

    identity["phone"] = admin
    assert len(client.get("/api/v1/admin/records/payments?state=upi_review").json()["items"]) == 2
    assert client.patch(f"{admin_base}/buyer/receipt", json=verify).status_code == 204
    assert client.patch(f"{admin_base}/buyer/receipt", json=verify).status_code == 204
    assert client.patch(f"{admin_base}/seller/receipt", json=verify).status_code == 409
    assert client.patch(f"{admin_base}/seller/receipt", json={**verify, "decision": "reject"}).status_code == 204
    identity["phone"] = seller
    assert client.get(f"{deal_url}/contact").status_code == 403
    corrected = "123456789013"
    assert client.post(f"{base}/reference", json={"reference": corrected}).status_code == 200
    identity["phone"] = admin
    assert client.patch(f"{admin_base}/seller/receipt", json=verify).status_code == 409
    assert client.patch(f"{admin_base}/seller/receipt", json={**verify, "reference": corrected}).status_code == 204
    for account in (buyer, seller):
        identity["phone"] = account
        assert client.get(f"{deal_url}/contact").status_code == 200


def test_manual_upi_late_credit_is_refunded_after_cancel(upi_deal):
    client, db, identity, _, seller, buyer, _, deal, _ = upi_deal
    admin, _ = add_admin(client, db, identity)
    deal_url = f"/api/v1/deals/{deal}"
    base = f"{deal_url}/payments/upi"
    admin_base = f"/api/v1/admin/deals/{deal}/upi/buyer"
    identity["phone"] = buyer
    assert client.post(f"{base}/start").status_code == 200
    identity["phone"] = seller
    assert client.post(f"{deal_url}/refunds", json={"action": "cancel"}).status_code == 200
    assert client.post(f"{base}/start").status_code == 409
    identity["phone"] = buyer
    incoming = "123456789015"
    assert client.post(f"{base}/reference", json={"reference": incoming}).status_code == 200
    identity["phone"] = admin
    assert client.patch(f"{admin_base}/receipt", json={
        "reference": incoming, "decision": "verify", "reason": "Late bank credit matched",
    }).status_code == 204
    identity["phone"] = buyer
    refund = client.get(f"{deal_url}/refunds").json()["own_refund"]
    assert refund["status"] == "QUEUED" and refund["amount_paise"] == 100_000
    assert client.get(f"{deal_url}/contact").status_code == 403
    identity["phone"] = admin
    refund_confirmation = {"reference": "123456789016", "reason": "Matched full refund bank debit"}
    for _ in range(2):
        assert client.patch(f"{admin_base}/refund", json=refund_confirmation).status_code == 204
    identity["phone"] = buyer
    assert client.get(f"{deal_url}/payments").json()["buyer_status"] == "REFUNDED"
    assert client.get(f"{deal_url}/refunds").json()["own_refund"]["status"] == "PROCESSED"
