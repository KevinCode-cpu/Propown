import re

from geoalchemy2 import Geography
from sqlalchemy import case, cast, false, func, literal, null, select
from sqlalchemy.engine import Connection, RowMapping

from ..area import square_metres
from ..models import properties, users
from .visibility import publicly_available as available
from .schemas import CatalogFilters, CatalogPage, Coordinates, PublicProperty

columns = properties.c
public_columns = (
    columns.id,
    columns.title,
    columns.category,
    columns.locality,
    columns.district,
    columns.state,
    columns.area,
    columns.unit,
    columns.price_per_unit,
    columns.status,
    columns.description,
    columns.road,
    columns.features,
    columns.photos,
    columns.latitude,
    columns.longitude,
    columns.confirmed,
    columns.published,
    select(users.c.id).where(users.c.id == columns.owner_id, users.c.active.is_(True))
    .exists().label("interest_open"),
)


def public_property(row: RowMapping) -> PublicProperty:
    return PublicProperty(approximate=(row.latitude, row.longitude), **row)


def get_property(connection: Connection, property_id: str) -> PublicProperty | None:
    row = connection.execute(
        select(*public_columns).where(available, columns.id == property_id)
    ).mappings().one_or_none()
    return public_property(row) if row else None


def list_districts(connection: Connection, state: str) -> list[str]:
    district = func.btrim(columns.district)
    return list(connection.scalars(
        select(district).where(available, func.lower(func.btrim(columns.state)) == state.strip().lower(), district != "")
        .distinct().order_by(district)
    ))


def search_origin(connection: Connection, filters: CatalogFilters, location_rules) -> Coordinates | None:
    if filters.latitude is not None and filters.longitude is not None:
        return filters.latitude, filters.longitude
    if not location_rules:
        return None
    latitude, longitude = connection.execute(
        select(func.avg(columns.latitude), func.avg(columns.longitude)).where(available, *location_rules)
    ).one()
    if latitude is None or longitude is None:
        return None
    return float(latitude), float(longitude)


def search_properties(connection: Connection, filters: CatalogFilters) -> CatalogPage:
    region = []
    if filters.state:
        region.append(func.lower(func.btrim(columns.state)) == filters.state.lower())
    if filters.district:
        region.append(func.lower(func.btrim(columns.district)) == filters.district.lower())
    searchable = func.lower(func.concat_ws(
        " ", columns.locality, columns.district, columns.state, columns.title
    ))
    place = [
        searchable.contains(part, autoescape=True)
        for part in dict.fromkeys(re.split(r"[,\s]+", filters.location.lower()))
        if part
    ]
    origin = search_origin(connection, filters, [*region, *place])
    rules = [available, *region]
    # A radius around a place name includes nearby places. Structured region filters stay exact.
    if filters.radius is None or filters.latitude is not None:
        rules.extend(place)
    if filters.category:
        rules.append(func.lower(columns.category) == filters.category.lower())

    total = columns.area * columns.price_per_unit
    area_sqm = columns.area * case(square_metres, value=columns.unit)
    area = columns.area
    conversion = square_metres.get(filters.unit)
    if filters.unit:
        converted = area_sqm / conversion if conversion is not None else null()
        area = case((columns.unit == filters.unit, columns.area), else_=converted)
    area_for_range = area_sqm if conversion is not None else area
    scale = conversion if conversion is not None else 1

    # Compare in a common unit without rounding conversions at the filter boundaries.
    for expression, minimum, maximum, multiplier in [
        (total, filters.min, filters.max, 1),
        (area_for_range, filters.min_area, filters.max_area, scale),
        (total * scale, filters.min_per_unit, filters.max_per_unit, area_for_range),
    ]:
        if minimum is not None:
            rules.append(expression >= literal(minimum) * multiplier)
        if maximum is not None:
            rules.append(expression <= literal(maximum) * multiplier)

    distance = null()
    if origin:
        point = cast(func.ST_SetSRID(func.ST_MakePoint(origin[1], origin[0]), 4326), Geography)
        distance = func.ST_Distance(columns.public_location, point) / 1000.0
        if filters.radius is not None:
            rules.append(func.ST_DWithin(columns.public_location, point, filters.radius * 1000))
    elif filters.radius is not None:
        rules.append(false())

    sort_area = area if filters.unit else area_sqm
    ordering = {
        "nearest": (distance.asc(),) if origin else (),
        "price-asc": (total.asc(),),
        "price-desc": (total.desc(),),
        "area-asc": (sort_area.asc().nulls_last(), area_sqm.asc().nulls_last(), columns.unit, columns.area.asc()),
        "area-desc": (sort_area.desc().nulls_last(), area_sqm.desc().nulls_last(), columns.unit, columns.area.desc()),
    }
    order = (*ordering.get(filters.sort, ()), columns.published.desc(), columns.id)

    statement = (
        select(*public_columns, distance.label("distance"))
        .where(*rules)
        .order_by(*order)
        .limit(filters.limit)
        .offset(filters.offset)
    )
    count = connection.scalar(select(func.count()).select_from(properties).where(*rules)) or 0
    rows = connection.execute(statement).mappings()
    items = [public_property(row) for row in rows]
    next_offset = filters.offset + len(items)
    return CatalogPage(
        items=items,
        total=count,
        next_offset=next_offset if items and next_offset < count else None,
        origin=origin,
    )
