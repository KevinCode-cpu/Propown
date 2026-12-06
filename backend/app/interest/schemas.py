from datetime import datetime
from typing import Generic, Literal, TypeVar
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

Status = Literal["Pending", "Accepted", "Rejected", "Withdrawn", "Closed"]
Direction = Literal["sent", "received"]
T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    next_offset: int | None


class SendInterest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    property_id: str = Field(min_length=1, max_length=64)
    submission_key: UUID


class RespondToInterest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["Accepted", "Rejected", "Withdrawn"]


class InterestRequest(BaseModel):
    id: str
    property_id: str
    property_title: str
    property_available: bool
    status: Status
    direction: Direction
    conversation_id: str | None
    created_at: datetime
    updated_at: datetime


class ListingInterest(BaseModel):
    can_send: bool
    reason: Literal["own_listing", "unavailable", "open_request"] | None
    latest: InterestRequest | None


class Conversation(BaseModel):
    id: str
    property_id: str
    property_title: str
    property_available: bool
    counterpart: Literal["Buyer", "Seller"]
    created_at: datetime


AvailabilityAnswer = Literal["sold", "in_progress", "available"]


class AvailabilityInfo(BaseModel):
    property_id: str
    district: str
    area: float
    unit: str
    status: str
    reminder_count: int
    closed: bool
    answer: AvailabilityAnswer | None
    resulting_status: str | None


class InterestNotification(BaseModel):
    availability: AvailabilityInfo | None = None
    id: str
    property_title: str
    direction: Direction
    deal_id: str | None
    event: Status | Literal['RefundTicket', 'DealClosed', 'RefundReview', 'Availability']
    created_at: datetime
    read: bool
