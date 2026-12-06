"""Copy a migrated local Propown database into an empty hosted database."""

import os

from psycopg import sql
from sqlalchemy.engine import Connection, make_url

from .config import Settings, get_settings, is_supabase_host
from .database import get_engine
from .deployment import database_ready
from .models import metadata


def copy_marketplace(source: Connection, target: Connection) -> int:
    source.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    if not database_ready(source) or not database_ready(target):
        raise RuntimeError("Both databases must have PostGIS and the current Propown migrations.")
    if target.exec_driver_sql("SELECT current_schema()").scalar_one() != "propown":
        raise RuntimeError("The target must use the private propown schema.")

    tables = metadata.sorted_tables
    target_tables = [sql.Identifier("propown", table.name) for table in tables]
    with source.connection.driver_connection.cursor() as source_cursor, \
            target.connection.driver_connection.cursor() as target_cursor:
        target_cursor.execute(sql.SQL("LOCK TABLE {} IN SHARE ROW EXCLUSIVE MODE").format(
            sql.SQL(", ").join(target_tables),
        ))
        for table in target_tables:
            target_cursor.execute(sql.SQL("SELECT 1 FROM {} LIMIT 1").format(table))
            if target_cursor.fetchone():
                raise RuntimeError("The target already contains Propown records. Use an empty project database.")

        for table, target_table in zip(tables, target_tables, strict=True):
            source_table = sql.Identifier("public", table.name)
            columns = sql.SQL(", ").join(sql.Identifier(column.name) for column in table.columns
                                           if column.computed is None)
            with source_cursor.copy(sql.SQL("COPY {} ({}) TO STDOUT").format(source_table, columns)) as reader, \
                    target_cursor.copy(sql.SQL("COPY {} ({}) FROM STDIN").format(target_table, columns)) as writer:
                for block in reader:
                    writer.write(block)

            source_cursor.execute(sql.SQL("SELECT count(*) FROM {}").format(source_table))
            target_cursor.execute(sql.SQL("SELECT count(*) FROM {}").format(target_table))
            if source_cursor.fetchone() != target_cursor.fetchone():
                raise RuntimeError(f"Row counts differ after copying {table.name}.")

            for column in table.columns:
                if column.identity is None:
                    continue
                source_cursor.execute("SELECT pg_sequence_last_value(pg_get_serial_sequence(%s, %s)::regclass)",
                                      (f"public.{table.name}", column.name))
                previous = source_cursor.fetchone()[0] or 0
                target_cursor.execute(sql.SQL("SELECT max({}) FROM {}").format(sql.Identifier(column.name), target_table))
                largest_id = target_cursor.fetchone()[0] or 0
                target_cursor.execute(sql.SQL("ALTER TABLE {} ALTER COLUMN {} RESTART WITH {}").format(
                    target_table, sql.Identifier(column.name), sql.Literal(max(previous, largest_id) + 1),
                ))
    return len(tables)


def main() -> None:
    source_url = Settings.require_postgresql(os.getenv("SOURCE_DATABASE_URL"))
    target_url = get_settings().migration_database_url
    if not source_url or make_url(source_url).host not in ("127.0.0.1", "localhost", "::1"):
        raise RuntimeError("Set SOURCE_DATABASE_URL to the local Propown database.")
    if not target_url or not is_supabase_host(make_url(target_url).host):
        raise RuntimeError("Set MIGRATION_DATABASE_URL to the prepared Supabase project.")
    with get_engine(source_url).connect() as source, get_engine(target_url).begin() as target:
        tables = copy_marketplace(source, target)
    print(f"Copied and checked {tables} Propown application tables.")


if __name__ == "__main__":
    main()
