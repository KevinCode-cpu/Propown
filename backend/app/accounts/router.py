from datetime import datetime
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import Connection, RowMapping

from ..catalog.schemas import Unit
from ..database import database_connection
from ..models import user_roles, users
from ..rate_limits import consume_account_request, request_scope, write_methods
from .security import VerifiedIdentity

router = APIRouter(prefix="/users", tags=["My account"])
Database = Annotated[Connection, Depends(database_connection)]


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=120)
    state: str = Field(min_length=1, max_length=120)
    district: str = Field(min_length=1, max_length=120)
    locality: str = Field(default="", max_length=120)
    unit: Unit


class Profile(BaseModel):
    id: str
    name: str
    mobile: str | None
    email: str | None
    state: str
    district: str
    locality: str
    unit: Unit
    registered_at: datetime
    complete: bool
    is_admin: bool


def profile_is_complete(account: RowMapping) -> bool:
    return bool(account.name and account.state and account.district)


def account_profile(database: Connection, account: RowMapping) -> Profile:
    is_admin = database.scalar(select(user_roles.c.role).where(
        user_roles.c.user_id == account.id, user_roles.c.role == "admin",
    )) is not None
    return Profile(**account, complete=profile_is_complete(account), is_admin=is_admin)


def current_account(identity: VerifiedIdentity, database: Database) -> RowMapping:
    account = database.execute(
        select(users).where(users.c.firebase_uid == identity.uid)
    ).mappings().one_or_none()
    if account is None or not account.active:
        raise HTTPException(403, "This account is unavailable. Sign in again to continue.")
    return account


Account = Annotated[RowMapping, Depends(current_account)]


def completed_account(account: Account, request: Request, database: Database) -> RowMapping:
    if not profile_is_complete(account):
        raise HTTPException(403, "Complete your profile to continue.")
    if request.method in write_methods:
        consume_account_request(database, account.id, request_scope(request))
    return account


def private_response(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


CompletedAccount = Annotated[RowMapping, Depends(completed_account)]


@router.get("/me", response_model=Profile)
def get_profile(identity: VerifiedIdentity, database: Database, response: Response) -> Profile:
    statement = insert(users).values(
        id=str(uuid4()), firebase_uid=identity.uid, mobile=identity.mobile, email=identity.email,
    )
    account = database.execute(
        statement.on_conflict_do_update(
            index_elements=[users.c.firebase_uid],
            set_={"mobile": identity.mobile, "email": identity.email},
            where=users.c.active.is_(True),
        ).returning(*users.c)
    ).mappings().one_or_none()
    if account is None:
        raise HTTPException(403, "This account is unavailable.")
    database.commit()
    response.headers["Cache-Control"] = "no-store"
    return account_profile(database, account)


@router.put("/me", response_model=Profile)
def save_profile(profile: ProfileUpdate, account: Account, database: Database, response: Response) -> Profile:
    saved = database.execute(
        update(users).where(users.c.id == account.id, users.c.active.is_(True))
        .values(**profile.model_dump()).returning(*users.c)
    ).mappings().one_or_none()
    if saved is None:
        raise HTTPException(403, "This account is unavailable.")
    database.commit()
    response.headers["Cache-Control"] = "no-store"
    return account_profile(database, saved)
