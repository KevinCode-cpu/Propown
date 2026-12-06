from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from sqlalchemy.engine import Connection

from ..database import database_connection
from . import repository
from .schemas import CatalogFilters, CatalogPage, PublicProperty

router = APIRouter(prefix="/properties", tags=["Public property catalog"])
Database = Annotated[Connection, Depends(database_connection)]


@router.get("", response_model=CatalogPage)
def list_properties(filters: Annotated[CatalogFilters, Query()], database: Database) -> CatalogPage:
    return repository.search_properties(database, filters)


@router.get("/filters/districts")
def districts(state: Annotated[str, Query(min_length=1, max_length=160)], database: Database) -> list[str]:
    return repository.list_districts(database, state)


@router.get("/{property_id}", response_model=PublicProperty)
def property_detail(
    property_id: Annotated[str, Path(min_length=1, max_length=64)], database: Database
) -> PublicProperty:
    listing = repository.get_property(database, property_id)
    if listing is None:
        raise HTTPException(404, "Property not found.")
    return listing
