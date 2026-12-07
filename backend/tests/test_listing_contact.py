import pytest
from pydantic import ValidationError

from app.seller.schemas import ListingInput
from test_seller import listing_payload


@pytest.mark.parametrize("status", ["Draft", "Available"])
@pytest.mark.parametrize("fields", [
    {"title": "Ramgarh land +91 98765-01234"},
    {"description": "Area with a paved approach. नौ आठ सात छह पाँच शून्य एक दो तीन चार"},
    {"description": "An open field. девять восемь семь шесть пять ноль один два три четыре"},
    {"road": "Call ９８７６５・０１２３４"},
    {"features": ["9 8 7 6 5", "0 1 2 3 4"]},
    {"description": "An open field. 98765", "features": ["01234"]},
    {"locality": "Kuju ९८७६५०१२३४"},
    {"district": "Other 98765 01234"},
    {"state": "Jharkhand seller@example.com"},
])
def test_listing_text_blocks_contact_details_in_drafts_and_publications(status, fields):
    with pytest.raises(ValidationError, match="Remove .*contact details"):
        ListingInput.model_validate(listing_payload(status=status, **fields))


def test_listing_text_allows_property_information_and_structured_values():
    listing = ListingInput.model_validate(listing_payload(
        title="Residential plot no. 118/4 near Kuju",
        description="Level land with a 20 ft road. Asking price ₹1,00,00,000. Visit the property on Sunday.",
        road="Road no. 6, 30 ft wide",
        pricePerUnit=10000000000,
    ))
    assert listing.price_per_unit == 10000000000
