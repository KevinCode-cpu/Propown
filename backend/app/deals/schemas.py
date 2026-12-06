from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from ..catalog.schemas import Unit

OfferStatus = Literal["Pending", "Accepted", "Rejected", "Withdrawn", "Countered", "Confirmed"]


class NewOffer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    submission_key: UUID
    counter_to_id: UUID | None = None
    area: Decimal = Field(gt=0, max_digits=18, decimal_places=4)
    unit: Unit
    price_per_unit: Decimal = Field(gt=0, max_digits=18, decimal_places=2)


class OfferAction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["accept", "reject", "withdraw", "confirm"]


class Terms(BaseModel):
    area: Decimal
    unit: Unit
    price_per_unit: Decimal
    total_value: Decimal
    square_metres_per_unit: Decimal | None
    state: str
    district: str


class Offer(Terms):
    id: str
    mine: bool
    status: OfferStatus
    counter_to_id: str | None
    buyer_confirmed_at: datetime | None
    seller_confirmed_at: datetime | None
    created_at: datetime


class Deal(Terms):
    resolution: str | None = None
    id: str
    offer_id: str
    conversation_id: str
    property_id: str
    property_title: str
    commission_per_party: Decimal
    combined_commission: Decimal
    buyer_confirmed_at: datetime
    seller_confirmed_at: datetime
    confirmed_at: datetime


class ListingTerms(BaseModel):
    area: Decimal
    unit: Unit
    price_per_unit: Decimal


class Negotiation(BaseModel):
    listing: ListingTerms
    available: bool
    active_offer: Offer | None
    deal: Deal | None
    items: list[Offer]
    next_offset: int | None
