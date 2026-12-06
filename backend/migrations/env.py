from alembic import context
from geoalchemy2.alembic_helpers import render_item

from app.config import get_settings, is_supabase_host
from app.database import get_engine
from app.models import metadata
from sqlalchemy import text
from sqlalchemy.engine import make_url


def include_object(_object, name, object_type, reflected, _compare_to):
    return not (reflected and object_type == "table" and name == "spatial_ref_sys")


settings = get_settings()
url = settings.migration_database_url or settings.database_url
if not url:
    raise RuntimeError("Set DATABASE_URL before running migrations.")

if context.is_offline_mode():
    context.configure(url=url, target_metadata=metadata, literal_binds=True)
    with context.begin_transaction():
        if is_supabase_host(make_url(url).host):
            context.execute("SET LOCAL search_path TO propown, extensions")
        context.run_migrations()
else:
    with get_engine(url).connect() as connection:
        if is_supabase_host(make_url(url).host):
            with connection.begin():
                if connection.scalar(text("SELECT current_schema()")) != "propown":
                    raise RuntimeError("Create the private Propown schema with python -m app.deploy_db first.")
        context.configure(
            connection=connection,
            target_metadata=metadata,
            include_object=include_object,
            render_item=render_item,
        )
        with context.begin_transaction():
            context.run_migrations()
