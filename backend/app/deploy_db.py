"""Prepare the production schema and grant an unprivileged API role."""
import os

from alembic import command
from alembic.config import Config
from psycopg import sql
from sqlalchemy import text
from sqlalchemy.engine import make_url

from .config import get_settings, is_supabase_host
from .database import get_engine


def main():
    settings = get_settings()
    owner_url = settings.migration_database_url or settings.database_url
    password = os.getenv("PROPOWN_APP_DB_PASSWORD")
    if not owner_url:
        raise RuntimeError("Set MIGRATION_DATABASE_URL in the migration job.")

    hosted = is_supabase_host(make_url(owner_url).host)
    if not hosted and not password:
        raise RuntimeError("Set PROPOWN_APP_DB_PASSWORD in the migration job.")
    schema = sql.Identifier("propown" if hosted else "public")
    engine = get_engine(owner_url)
    if hosted:
        with engine.begin() as database:
            if database.scalar(text("SELECT to_regnamespace('propown')")) is None:
                database.execute(text("CREATE SCHEMA propown"))
            database.execute(text("REVOKE ALL ON SCHEMA propown FROM PUBLIC"))
            if database.scalar(text("SELECT to_regnamespace('extensions')")) is None:
                database.execute(text("CREATE SCHEMA extensions"))
            if not database.scalar(text("SELECT 1 FROM pg_extension WHERE extname='postgis'")):
                database.execute(text("CREATE EXTENSION postgis WITH SCHEMA extensions"))
            postgis_schema = database.scalar(text(
                "SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace "
                "WHERE e.extname='postgis'"
            ))
            if postgis_schema != "extensions":
                raise RuntimeError("PostGIS must be installed in the extensions schema of the Supabase project.")
            if not database.scalar(text("SELECT has_schema_privilege(current_user, 'extensions', 'USAGE')")):
                raise RuntimeError("Grant USAGE on schema extensions to the Supabase migration role.")
        if engine.dialect.default_schema_name != "propown":
            engine.dispose()
            get_engine.cache_clear()
            engine = get_engine(owner_url)
    command.upgrade(Config("alembic.ini"), "head")
    with engine.begin() as database:
        driver = database.connection.driver_connection
        with driver.cursor() as cursor:
            cursor.execute("SELECT 1 FROM pg_roles WHERE rolname = 'propown_app'")
            role_exists = cursor.fetchone() is not None
            if password:
                action = sql.SQL("ALTER") if role_exists else sql.SQL("CREATE")
                verifier = driver.pgconn.encrypt_password(password.encode(), b"propown_app", b"scram-sha-256")
                cursor.execute(sql.SQL(
                    "{} ROLE propown_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD {}"
                ).format(action, sql.Literal(verifier.decode())))
            elif not role_exists:
                raise RuntimeError("Provision the propown_app database login before running this migration job.")
            cursor.execute("SELECT has_database_privilege('propown_app', current_database(), 'CONNECT')")
            if not cursor.fetchone()[0]:
                cursor.execute(sql.SQL("GRANT CONNECT ON DATABASE {} TO propown_app").format(
                    sql.Identifier(database.engine.url.database),
                ))
            cursor.execute(sql.SQL("GRANT USAGE ON SCHEMA {} TO propown_app").format(schema))
            cursor.execute(sql.SQL("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA {} TO propown_app").format(schema))
            cursor.execute(sql.SQL("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA {} TO propown_app").format(schema))
            cursor.execute("REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM propown_app")
            if hosted:
                cursor.execute("SELECT has_schema_privilege('propown_app', 'extensions', 'USAGE')")
                if not cursor.fetchone()[0]:
                    cursor.execute("GRANT USAGE ON SCHEMA extensions TO propown_app")
                    cursor.execute("SELECT has_schema_privilege('propown_app', 'extensions', 'USAGE')")
                    if not cursor.fetchone()[0]:
                        raise RuntimeError("Grant USAGE on schema extensions to propown_app as the schema owner.")
            else:
                cursor.execute("REVOKE INSERT, UPDATE, DELETE ON spatial_ref_sys FROM propown_app")
            cursor.execute("REVOKE UPDATE, DELETE ON admin_audit_logs, deals FROM propown_app")


if __name__ == "__main__":
    main()
