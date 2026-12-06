"""Keep private saved listings and recent views by account."""

import sqlalchemy as sa
from alembic import op

revision = "0015_buyer_activity"
down_revision = "0014_manual_upi"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table, timestamp in (("saved_properties", "saved_at"), ("recently_viewed_properties", "viewed_at")):
        op.create_table(
            table,
            sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("property_id", sa.String(64), sa.ForeignKey("properties.id", ondelete="CASCADE"), primary_key=True),
            sa.Column(timestamp, sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        )
        op.create_index(f"ix_{table}_property_id", table, ["property_id"])
        op.create_index(f"ix_{table}_recent", table, ["user_id", sa.text(f"{timestamp} DESC"), sa.text("property_id DESC")])


def downgrade() -> None:
    op.drop_table("recently_viewed_properties")
    op.drop_table("saved_properties")
