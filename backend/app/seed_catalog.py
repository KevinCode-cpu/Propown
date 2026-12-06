from datetime import date

from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert

from .config import get_settings
from .database import get_engine
from .models import properties

SAMPLE_LISTINGS = [
    ("sample-1", "Residential plot in Ramgarh", "Residential", "Chitarpur", "Ramgarh", 15, 150000, 23.6, 85.7),
    ("sample-2", "Open agricultural land in Hazaribagh", "Agricultural", "Ichak", "Hazaribagh", 60, 45000, 24.1, 85.4),
    ("sample-3", "Roadside commercial plot in Ranchi", "Commercial", "Ormanjhi", "Ranchi", 20, 250000, 23.5, 85.5),
    ("sample-4", "Residential plot near Kuju", "Residential", "Kuju", "Ramgarh", 12, 125000, 23.7, 85.5),
    ("sample-5", "Farmland near Bokaro", "Agricultural", "Chas", "Bokaro", 80, 35000, 23.6, 86.2),
    ("sample-6", "Industrial land near Dhanbad", "Industrial", "Govindpur", "Dhanbad", 40, 180000, 23.8, 86.5),
]


def main() -> None:
    url = get_settings().database_url
    if not url:
        raise RuntimeError("Set DATABASE_URL before seeding the local catalog.")
    listings = []
    for listing_id, title, category, locality, district, area, price, latitude, longitude in SAMPLE_LISTINGS:
        listings.append(
            {
                "id": listing_id,
                "title": title,
                "category": category,
                "locality": locality,
                "district": district,
                "state": "Jharkhand",
                "area": area,
                "unit": "Dismil",
                "price_per_unit": price,
                "status": "Available",
                "description": "Fictional land listing for the Propown development preview.",
                "road": "20 ft approach road",
                "features": ["Road access", "Electricity nearby", "Level terrain"],
                "photos": [f"/sample-plots/{listing_id}.jpg"],
                "latitude": latitude,
                "longitude": longitude,
                "published": date.today(),
                "confirmed": date.today(),
            }
        )
    seed = insert(properties)
    with get_engine(url).begin() as connection:
        connection.execute(
            seed.on_conflict_do_update(
                index_elements=["id"],
                set_={"photos": seed.excluded.photos},
                where=properties.c.owner_id.is_(None) & (func.cardinality(properties.c.photos) == 0),
            ),
            listings,
        )
    print("Development sample catalog is ready.")


if __name__ == "__main__":
    main()
