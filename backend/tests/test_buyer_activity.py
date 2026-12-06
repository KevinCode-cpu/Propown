from datetime import date

from fastapi.testclient import TestClient
from sqlalchemy import func, insert, select, update

from app.accounts.security import FirebaseIdentity
from app.main import app
from app.models import properties, recently_viewed_properties
from test_seller import complete_profile, preview


base = "/api/v1/users/me"
saved = f"{base}/saved-properties"
recent = f"{base}/recently-viewed"


def listing(property_id, **changes):
    return {
        "id": property_id, "title": "Field in Ramgarh", "category": "Agricultural",
        "locality": "Kuju", "district": "Ramgarh", "state": "Jharkhand", "area": 1,
        "unit": "Acre", "price_per_unit": 100000, "status": "Available", "description": "",
        "road": "", "features": [], "photos": [], "latitude": 23.6, "longitude": 85.6,
        "confirmed": date.today(), "published": date.today(), **changes,
    }


def test_activity_requires_sign_in():
    with TestClient(app) as client:
        for method, url in (
            ("GET", saved), ("GET", f"{saved}/ids"), ("PUT", f"{saved}/one"),
            ("DELETE", f"{saved}/one"), ("GET", recent), ("PUT", f"{recent}/one"), ("DELETE", recent),
        ):
            assert client.request(method, url).status_code == 401


def test_activity_is_private_and_respects_current_listing_visibility(preview):
    client, database, identity = preview
    first = identity["phone"]
    complete_profile(client)
    database.execute(insert(properties), [listing("one"), listing("two")])
    database.commit()

    assert client.put(f"{saved}/missing").status_code == 404
    assert client.put(f"{recent}/missing").status_code == 404
    for _ in range(2):
        assert client.put(f"{saved}/one").status_code == 204
    for item in ("one", "two", "one"):
        assert client.put(f"{recent}/{item}").status_code == 204
    response = client.get(saved)
    assert response.headers["Cache-Control"] == "no-store"
    [card] = response.json()["items"]
    assert card["id"] == "one" and {"owner", "mobile", "latitude", "boundary"}.isdisjoint(card)
    assert [card["id"] for card in client.get(recent).json()] == ["one", "two"]

    identity["phone"] = FirebaseIdentity("other", "+916000000002")
    complete_profile(client)
    assert client.get(f"{saved}/ids").json() == []
    assert client.get(recent).json() == []
    assert client.delete(f"{saved}/one").status_code == 204
    assert client.delete(recent).status_code == 204

    identity["phone"] = first
    assert client.get(f"{saved}/ids").json() == ["one"]
    assert len(client.get(recent).json()) == 2
    database.execute(update(properties).where(properties.c.id == "one").values(admin_hidden=True))
    database.commit()
    assert client.get(saved).json()["items"] == []
    assert client.get(f"{saved}/ids").json() == []
    assert [card["id"] for card in client.get(recent).json()] == ["two"]
    assert client.put(f"{saved}/one").status_code == 404
    assert client.put(f"{recent}/one").status_code == 404
    assert client.delete(f"{saved}/one").status_code == 204
    assert client.delete(recent).status_code == 204
    assert client.get(recent).json() == []


def test_saved_pages_are_complete_and_recent_history_is_bounded(preview):
    client, database, _ = preview
    complete_profile(client)
    ids = [f"listing-{index:02}" for index in range(31)]
    database.execute(insert(properties), [listing(id) for id in ids])
    database.commit()
    for id in ids:
        assert client.put(f"{saved}/{id}").status_code == 204
        assert client.put(f"{recent}/{id}").status_code == 204
    first = client.get(saved).json()
    assert len(first["items"]) == 24
    last = client.get(saved, params={"offset": first["next_offset"]}).json()
    assert last["next_offset"] is None
    assert [item["id"] for item in first["items"] + last["items"]] == ids[::-1]
    assert [item["id"] for item in client.get(recent).json()] == ids[:0:-1]
    assert database.scalar(select(func.count()).select_from(recently_viewed_properties)) == 30
