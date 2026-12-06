"""Pin the search path of the immutable-history triggers."""

from alembic import op

revision = "0013_trigger_search_path"
down_revision = "0012_google_identity"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER FUNCTION propown_protect_deal_snapshot() SET search_path TO pg_catalog")
    op.execute("ALTER FUNCTION propown_admin_audit_append_only() SET search_path TO pg_catalog")


def downgrade() -> None:
    op.execute("ALTER FUNCTION propown_admin_audit_append_only() RESET search_path")
    op.execute("ALTER FUNCTION propown_protect_deal_snapshot() RESET search_path")
