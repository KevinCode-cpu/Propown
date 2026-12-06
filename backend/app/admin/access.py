from typing import Annotated

from fastapi import Depends, HTTPException
from sqlalchemy import insert, select
from sqlalchemy.engine import RowMapping

from ..accounts.router import CompletedAccount, Database
from ..models import admin_audit_logs, user_roles, users


def administrator(account: CompletedAccount, database: Database):
    role = database.scalar(select(user_roles.c.role).join(users).where(
        user_roles.c.user_id == account.id, user_roles.c.role == "admin", users.c.active.is_(True),
    ).with_for_update(of=user_roles, read=True))
    if role is None:
        raise HTTPException(403, "Administrator access is required.")
    return account


Admin = Annotated[RowMapping, Depends(administrator)]


def audit(database, actor_id, action, target_id, reason):
    database.execute(insert(admin_audit_logs).values(
        actor_id=actor_id, action=action, target_id=str(target_id), reason=reason,
    ))
