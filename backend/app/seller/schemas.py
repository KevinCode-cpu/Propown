import re
import unicodedata
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from ..catalog.schemas import PublicProperty, Unit

Latitude = Annotated[float, Field(ge=-90, le=90)]
Longitude = Annotated[float, Field(ge=-180, le=180)]
ContactPattern = re.compile(
    r"\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|(?:\d[\s().+-]*){10}|https?://|www\.",
    re.IGNORECASE,
)


class Boundary(BaseModel):
    type: Literal["Polygon"]
    coordinates: list[list[tuple[Longitude, Latitude]]] = Field(min_length=1, max_length=1)

    @model_validator(mode="after")
    def validate_ring(self) -> "Boundary":
        ring = self.coordinates[0]
        if not 4 <= len(ring) <= 201 or ring[0] != ring[-1]:
            raise ValueError("Draw a closed boundary with 3 to 200 points.")
        return self


class ListingInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(max_length=160)
    category: Literal["Residential", "Agricultural", "Commercial", "Industrial", "Mixed-use", "Other"]
    description: str = Field(max_length=4000)
    road: str = Field(max_length=160)
    locality: str = Field(max_length=120)
    district: str = Field(max_length=120)
    state: str = Field(max_length=120)
    features: list[Annotated[str, Field(max_length=120)]] = Field(max_length=15)
    area: Decimal = Field(gt=0, max_digits=18, decimal_places=4)
    unit: Unit
    price_per_unit: Decimal = Field(alias="pricePerUnit", gt=0, max_digits=18, decimal_places=2)
    status: Literal["Draft", "Available"]
    exact_location: tuple[Latitude, Longitude]
    boundary: Boundary | None = None
    location_confirmed: bool
    declarations_accepted: bool
    photo_order: list[Annotated[str, Field(max_length=36)] | None] = Field(max_length=5)

    @model_validator(mode="after")
    def validate_publication(self) -> "ListingInput":
        if self.status == "Draft":
            return self
        if len(self.title) < 8 or len(self.description) < 20:
            raise ValueError("Add a descriptive title and description before publishing.")
        if not self.state or not self.district or not self.locality or not self.location_confirmed:
            raise ValueError("Complete and confirm the listing location.")
        if not self.declarations_accepted:
            raise ValueError("Complete all ownership declarations.")
        for value in (self.title, self.description, self.road, self.locality, self.district, self.state, *self.features):
            normalized = "".join(
                char for char in unicodedata.normalize("NFKC", value)
                if unicodedata.category(char) != "Cf"
            )
            if ContactPattern.search(normalized):
                raise ValueError("Remove contact details and web links from the listing.")
        return self


ListingStatus = Literal["Draft", "Available", "Inactive", "Withdrawn", "Sold", "Reserved", "Negotiating", "Awaiting Confirmation"]


class ListingSummary(BaseModel):
    admin_hidden: bool
    id: str
    title: str
    district: str
    area: float
    unit: Unit
    price_per_unit: float = Field(serialization_alias="pricePerUnit")
    status: ListingStatus


class ListingDetail(PublicProperty):
    admin_hidden: bool
    status: ListingStatus
    exact_location: tuple[Latitude, Longitude]
    boundary: Boundary | None
    photo_ids: list[str]


class StatusUpdate(BaseModel):
    status: Literal["Available", "Inactive", "Sold", "Withdrawn"]
