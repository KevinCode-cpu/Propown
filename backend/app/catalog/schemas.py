from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Unit = Literal["Dismil", "Katha", "Bigha", "Acre", "Square Feet", "Square Metre", "Hectare"]
Sort = Literal["recent", "nearest", "price-asc", "price-desc", "area-asc", "area-desc"]
Coordinates = tuple[float, float]
SearchText = Annotated[str, Field(max_length=160)]
SearchAmount = Annotated[Decimal, Field(ge=0, le=10**20)]


class CatalogFilters(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    location: SearchText = ""
    state: SearchText = ""
    district: SearchText = ""
    category: SearchText = ""
    min: SearchAmount | None = None
    max: SearchAmount | None = None
    min_area: SearchAmount | None = None
    max_area: SearchAmount | None = None
    min_per_unit: SearchAmount | None = None
    max_per_unit: SearchAmount | None = None
    latitude: float | None = Field(None, ge=-90, le=90)
    longitude: float | None = Field(None, ge=-180, le=180)
    radius: float | None = Field(None, gt=0, le=1000)
    unit: Unit | None = None
    sort: Sort = "recent"
    limit: int = Field(24, ge=1, le=100)
    offset: int = Field(0, ge=0)

    @model_validator(mode="after")
    def validate_filters(self) -> "CatalogFilters":
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Provide both latitude and longitude for a search point.")
        for label, minimum, maximum in (
            ("budget", self.min, self.max),
            ("land area", self.min_area, self.max_area),
            ("price per unit", self.min_per_unit, self.max_per_unit),
        ):
            if minimum is not None and maximum is not None and minimum > maximum:
                raise ValueError(f"Minimum {label} must be at or below the maximum.")
        return self


class PublicProperty(BaseModel):
    id: str
    title: str
    category: str
    locality: str
    district: str
    state: str
    area: float
    unit: Unit
    price_per_unit: float = Field(serialization_alias="pricePerUnit")
    status: Literal["Available"]
    description: str
    road: str
    features: list[str]
    photos: list[str]
    approximate: Coordinates
    confirmed: date
    published: date
    distance: float | None = None
    interest_open: bool = Field(default=False, serialization_alias="interestOpen")


class CatalogPage(BaseModel):
    items: list[PublicProperty]
    total: int
    next_offset: int | None
    origin: Coordinates | None
