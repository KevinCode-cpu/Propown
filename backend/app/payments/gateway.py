import base64
import binascii
import hmac
import os
import re
from functools import lru_cache
from io import BytesIO
from typing import Literal

import httpx
from fastapi import HTTPException
from PIL import Image
from pydantic import BaseModel, Field, ValidationError

from ..config import Settings, local_firebase_emulator
from .schemas import OrderId, PaymentId, Provider


def require_checkout(settings: Settings) -> None:
    if settings.commission_checkout_paused:
        raise HTTPException(409, "Propown commission checkout is paused.")


@lru_cache(maxsize=4)
def valid_upi_qr(encoded: str) -> bool:
    if not 1 <= len(encoded) <= 100_000:
        return False
    try:
        image_bytes = base64.b64decode(encoded, validate=True)
        with Image.open(BytesIO(image_bytes), formats=["PNG"]) as qr:
            if not (64 <= qr.width <= 1600 and 64 <= qr.height <= 1600):
                return False
            qr.verify()
    except (OSError, SyntaxError, binascii.Error, Image.DecompressionBombError):
        return False
    return True


def payment_provider(settings: Settings) -> Provider:
    emulator = os.getenv("FIREBASE_AUTH_EMULATOR_HOST", "")
    project = settings.firebase_project_id or ""
    if settings.payment_mode in ("razorpay_live", "manual_upi"):
        if emulator or settings.allow_firebase_emulator or not project or project.startswith("demo-"):
            return "disabled"
    elif not local_firebase_emulator(settings, emulator):
        return "disabled"
    if settings.payment_mode == "manual_upi" and not (
        re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,126}@[A-Za-z0-9][A-Za-z0-9.-]{0,62}", settings.upi_payee_id or "")
        and settings.upi_qr_png_base64
        and valid_upi_qr(settings.upi_qr_png_base64.get_secret_value())
    ):
        return "disabled"
    prefix = "rzp_live_" if settings.payment_mode == "razorpay_live" else "rzp_test_"
    if settings.payment_mode.startswith("razorpay_") and not (
        (settings.razorpay_key_id or "").startswith(prefix)
        and settings.razorpay_key_secret and settings.razorpay_key_secret.get_secret_value()
        and settings.razorpay_webhook_secret and settings.razorpay_webhook_secret.get_secret_value()
    ):
        return "disabled"
    return settings.payment_mode


def valid_signature(secret: str, message: bytes, signature: str) -> bool:
    return bool(re.fullmatch(r"[0-9a-fA-F]{64}", signature)) and hmac.compare_digest(
        hmac.digest(secret.encode(), message, "sha256").hex(), signature.lower(),
    )


class ProviderOrder(BaseModel):
    id: OrderId
    receipt: str
    amount: int = Field(strict=True)
    currency: Literal["INR"]


class ProviderPayment(BaseModel):
    id: PaymentId
    order_id: OrderId
    amount: int = Field(strict=True)
    currency: Literal["INR"]
    amount_refunded: int = Field(strict=True, ge=0)
    status: str
    captured: bool = Field(strict=True)


class Orders(BaseModel):
    items: list[ProviderOrder]


class Payments(BaseModel):
    items: list[ProviderPayment]


class ProviderRefund(BaseModel):
    id: str = Field(pattern=r"^rfnd_[A-Za-z0-9]{1,56}$")
    payment_id: PaymentId
    amount: int = Field(strict=True, gt=0)
    currency: Literal["INR"]
    receipt: str | None = None
    status: Literal["pending", "processed", "failed"]


class Refunds(BaseModel):
    items: list[ProviderRefund]


class Razorpay:
    def __init__(self, settings: Settings):
        self.provider = payment_provider(settings)
        if self.provider not in ("razorpay_test", "razorpay_live"):
            raise HTTPException(503, "Razorpay checkout is not configured.")
        self.key_id = settings.razorpay_key_id
        self.secret = settings.razorpay_key_secret.get_secret_value()

    def request(self, method: str, path: str, response_model, **kwargs):
        try:
            response = httpx.request(
                method, f"https://api.razorpay.com/v1/{path}", auth=(self.key_id, self.secret),
                timeout=5, follow_redirects=False, **kwargs,
            )
            response.raise_for_status()
            return response_model.model_validate_json(response.content)
        except (httpx.HTTPError, ValidationError) as error:
            raise HTTPException(502, "Razorpay could not verify the request. Check the payment status and retry.") from error

    def order(self, receipt: str, amount: int) -> ProviderOrder:
        existing = self.request("GET", "orders", Orders, params={"receipt": receipt, "count": 2}).items
        matches = [order for order in existing if order.receipt == receipt]
        if len(matches) > 1 or (existing and not matches):
            raise HTTPException(502, "Razorpay returned inconsistent order records.")
        order = matches[0] if matches else self.request("POST", "orders", ProviderOrder, json={
            "receipt": receipt, "amount": amount, "currency": "INR", "partial_payment": False,
        })
        if order.amount != amount or order.receipt != receipt:
            raise HTTPException(502, "Razorpay did not return the expected commission order.")
        return order

    def lookup_refunds(self, payment_id: str) -> list[ProviderRefund]:
        return self.request("GET", f"payments/{payment_id}/refunds", Refunds, params={"count": 100}).items

    def refund(self, payment_id: str, amount: int, receipt: str) -> ProviderRefund:
        return self.request("POST", f"payments/{payment_id}/refund", ProviderRefund,
                            headers={"X-Refund-Idempotency": receipt},
                            json={"amount": amount, "speed": "normal", "receipt": receipt})

    def refund_status(self, refund_id: str) -> ProviderRefund:
        return self.request("GET", f"refunds/{refund_id}", ProviderRefund)

    def payment(self, payment_id: str) -> ProviderPayment:
        payment = self.request("GET", f"payments/{payment_id}", ProviderPayment)
        if payment.id != payment_id:
            raise HTTPException(502, "Razorpay did not return the expected payment.")
        return payment

    def payments(self, order_id: str) -> list[ProviderPayment]:
        return self.request("GET", f"orders/{order_id}/payments", Payments).items
