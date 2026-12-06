import os
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, text

from app.database import database_connection, get_engine
from app.main import app
from app.models import properties

client = TestClient(app)


@pytest.fixture
def catalog(monkeypatch):
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to a migrated local PostGIS database.")
    with get_engine(url).connect() as connection, connection.begin():
        connection.execute(text(
            "CREATE TEMP TABLE properties (LIKE public.properties INCLUDING ALL) ON COMMIT DROP"
        ))
        connection.execute(text("CREATE TEMP TABLE users (LIKE public.users INCLUDING ALL) ON COMMIT DROP"))
        def row(listing_id, district, price, longitude, **changes):
            return {
                "id": listing_id, "title": f"Field in {district}", "category": "Agricultural",
                "locality": district, "district": district, "state": "Jharkhand", "area": 1,
                "unit": "Acre", "price_per_unit": price, "status": "Available", "description": "",
                "road": "", "features": [], "photos": [], "latitude": 23.6, "longitude": longitude,
                "confirmed": date(2026, 12, 5), "published": date(2026, 12, 5), **changes,
            }

        connection.execute(insert(properties), [
            row("near", "Ramgarh", 100000, 85.6),
            row("far", "Hazaribagh", 200000, 86.0),
            row("regional", "Ramgarh", 150000, 85.7, unit="Katha"),
            row("draft", "Ramgarh", 50000, 85.6, status="Draft"),
            row("sold", "Ramgarh", 50000, 85.6, status="Sold"),
        ])
        monkeypatch.setitem(app.dependency_overrides, database_connection, lambda: connection)
        yield client


def test_health_and_openapi():
    assert client.get("/api/v1/health").json() == {"status": "ok"}
    paths = client.get("/openapi.json").json()["paths"]
    assert {"get"} == paths["/api/v1/properties"].keys()


def test_catalog_serves_only_available_listings(catalog):
    response = catalog.get("/api/v1/properties", params={"limit": 1, "sort": "price-asc"})
    assert response.status_code == 200
    result = response.json()
    assert result["total"] == 3
    assert result["next_offset"] == 1
    assert result["items"][0]["id"] == "near"
    second = catalog.get("/api/v1/properties?limit=1&sort=price-asc&offset=1").json()
    assert second["items"][0]["id"] == "regional"

    detail = catalog.get("/api/v1/properties/near").json()
    assert detail["pricePerUnit"] == 100000
    assert detail["interestOpen"] is False
    assert detail["approximate"] == [23.6, 85.6]
    assert {"owner", "boundary", "mobile", "latitude", "longitude"}.isdisjoint(detail)
    for hidden in ("draft", "sold", "missing"):
        assert catalog.get(f"/api/v1/properties/{hidden}").status_code == 404


def test_filters_use_unit_conversions_and_literal_location_terms(catalog):
    response = catalog.get("/api/v1/properties", params={
        "location": "Ramgarh, Jharkhand", "category": "agricultural",
        "unit": "Dismil", "min_area": 99, "max_per_unit": 1100, "max": 110000,
    })
    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == ["near"]
    result = catalog.get("/api/v1/properties", params={"location": "%_"}).json()
    assert result["items"] == []


def test_postgis_radius_and_search_origin(catalog):
    response = catalog.get("/api/v1/properties", params={
        "latitude": 23.6, "longitude": 85.6, "radius": 15, "sort": "nearest",
    })
    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == ["near", "regional"]
    assert response.json()["items"][0]["distance"] == 0
    result = catalog.get("/api/v1/properties?district=Ramgarh&radius=15").json()
    assert result["origin"] == pytest.approx([23.6, 85.65])
    assert result["total"] == 2


def test_words_in_any_order_and_radius_across_districts(catalog):
    base = "/api/v1/properties"
    search = {"location": "jharkhand   ramgarh"}
    assert catalog.get(base, params=search).json()["total"] == 2
    nearby = catalog.get(base, params={**search, "radius": 50, "sort": "nearest"}).json()
    assert [item["id"] for item in nearby["items"]] == ["near", "regional", "far"]
    exact = catalog.get(base, params={"state": "jharkhand", "district": "ramgarh", "radius": 50}).json()
    assert exact["total"] == 2
    assert catalog.get(base, params={"location": "no match", "radius": 50}).json()["total"] == 0
    assert catalog.get(base, params={"radius": 50}).json()["total"] == 0
    assert catalog.get(f"{base}/filters/districts", params={"state": " Jharkhand "}).json() == [
        "Hazaribagh", "Ramgarh",
    ]


def test_combined_ranges_include_exact_converted_boundaries(catalog):
    base = "/api/v1/properties"
    response = catalog.get(base, params={
        "category": "agricultural", "max": 100000, "unit": "Dismil",
        "min_area": 100, "max_area": 100, "min_per_unit": 1000, "max_per_unit": 1000,
    })
    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == ["near"]
    assert catalog.get(base, params={"max": 0}).json()["total"] == 0
    assert catalog.get(base, params={"unit": "Katha", "min_area": 1}).json()["total"] == 1
    assert catalog.get(base, params={"unit": "Bigha"}).json()["total"] == 3


def test_invalid_search_parameters(catalog):
    for query in (
        "limit=101", "latitude=20", "latitude=91&longitude=20", "min=NaN", "sort=wrong",
        "min=200000&max=100000", "min_area=2&max_area=1", "min_per_unit=20&max_per_unit=10",
    ):
        assert catalog.get(f"/api/v1/properties?{query}").status_code == 422
