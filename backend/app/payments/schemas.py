from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

Provider = Literal["disabled", "local_test", "razorpay_test", "razorpay_live", "manual_upi"]
Party = Literal["buyer", "seller"]
PaymentStatus = Literal["UNPAID", "PROCESSING", "FAILED", "PAID", "PARTIALLY_REFUNDED", "REFUNDED"]
OrderId = Annotated[str, Field(pattern=r"^order_[A-Za-z0-9]{1,55}$")]
PaymentId = Annotated[str, Field(pattern=r"^pay_[A-Za-z0-9]{1,57}$")]


class CheckoutVerification(BaseModel):
    model_config = ConfigDict(extra="forbid")

    razorpay_order_id: OrderId
    razorpay_payment_id: PaymentId
    razorpay_signature: str = Field(pattern=r"^[a-fA-F0-9]{64}$")


class PaymentOverview(BaseModel):
    provider: Provider
    party: Party
    buyer_status: PaymentStatus
    seller_status: PaymentStatus
    can_checkout: bool
    can_refresh: bool
    checkout_message: str | None = None
    unlocked_at: datetime | None = None
    own_bank_reference: str | None = None
    can_submit_upi_reference: bool = False
    has_simulated_payments: bool = False


class CheckoutOrder(BaseModel):
    order_id: OrderId
    key_id: str
    amount_paise: int
    currency: Literal["INR"] = "INR"


class DealContact(BaseModel):
    name: str
    mobile: str | None
    email: str | None
    role: Party
    exact_location: tuple[float, float] | None
    boundary: dict | None
    unlocked_at: datetime
