"""Grant or revoke an admin role for a known, signed-in Firebase account."""
import argparse

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert

from ..config import get_settings
from ..database import get_engine
from ..models import user_roles, users
from .access import audit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("grant", "revoke"))
    parser.add_argument("firebase_uid", help="Exact UID from the configured Firebase project")
    arguments = parser.parse_args()
    database_url = get_settings().database_url
    if not database_url:
        parser.error("Configure DATABASE_URL.")
    with get_engine(database_url).begin() as database:
        target = database.execute(select(users.c.id, users.c.active).where(
            users.c.firebase_uid == arguments.firebase_uid,
        ).with_for_update()).one_or_none()
        if target is None:
            parser.error("Ask the account to sign in first and check its Firebase UID.")
        scope = (user_roles.c.user_id == target.id, user_roles.c.role == "admin")
        if arguments.action == "grant":
            if not target.active:
                parser.error("Restore the account before granting administrator access.")
            statement = insert(user_roles).values(user_id=target.id, role="admin").on_conflict_do_nothing()
        else:
            statement = delete(user_roles).where(*scope)
        if database.execute(statement).rowcount:
            audit(database, None, "role_" + arguments.action, target.id, "Database operator command")
        print("Administrator role granted." if arguments.action == "grant" else "Administrator role revoked.")


if __name__ == "__main__":
    main()
