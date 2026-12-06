"""Add buyer interest requests, private conversations and notifications."""

import sqlalchemy as sa
from alembic import op

revision = "0003_interest_requests"
down_revision = "0002_accounts_and_listings"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "interest_requests",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("property_id", sa.String(64), sa.ForeignKey("properties.id"), nullable=False),
        sa.Column("buyer_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("seller_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("submission_key", sa.String(36), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("buyer_id", "submission_key", name="uq_interest_buyer_submission"),
        sa.CheckConstraint("buyer_id <> seller_id", name="ck_interest_distinct_participants"),
        sa.CheckConstraint(
            "status IN ('Pending', 'Accepted', 'Rejected', 'Withdrawn', 'Closed')",
            name="ck_interest_status",
        ),
    )
    op.create_index(
        "uq_interest_open_buyer_property",
        "interest_requests", ["buyer_id", "property_id"], unique=True,
        postgresql_where=sa.text("status IN ('Pending', 'Accepted')"),
    )
    op.create_index(
        "ix_interest_seller_inbox", "interest_requests", ["seller_id", sa.text("updated_at DESC")],
    )
    op.create_index("ix_interest_property", "interest_requests", ["property_id"])
    op.create_table(
        "conversations",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "request_id", sa.String(36), sa.ForeignKey("interest_requests.id"),
            unique=True, nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_table(
        "interest_notifications",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("recipient_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("request_id", sa.String(36), sa.ForeignKey("interest_requests.id"), nullable=False),
        sa.Column("event", sa.String(12), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("request_id", "event", name="uq_interest_notification_event"),
        sa.CheckConstraint(
            "event IN ('Pending', 'Accepted', 'Rejected', 'Withdrawn', 'Closed')",
            name="ck_interest_notification_event",
        ),
    )
    op.create_index(
        "ix_interest_notifications_inbox", "interest_notifications",
        ["recipient_id", sa.text("created_at DESC")],
    )


def downgrade() -> None:
    op.drop_table("interest_notifications")
    op.drop_table("conversations")
    op.drop_table("interest_requests")
