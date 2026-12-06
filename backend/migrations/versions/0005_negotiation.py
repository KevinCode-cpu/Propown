"""Persist structured offers and immutable deal snapshots."""

import sqlalchemy as sa
from alembic import op

revision = "0005_negotiation"
down_revision = "0004_chat"
branch_labels = None
depends_on = None


def terms():
    return (
        sa.Column("area", sa.Numeric(18, 4), nullable=False),
        sa.Column("unit", sa.String(24), nullable=False),
        sa.Column("price_per_unit", sa.Numeric(18, 2), nullable=False),
        sa.Column("total_value", sa.Numeric(34, 2), nullable=False),
        sa.Column("square_metres_per_unit", sa.Numeric(18, 9)),
        sa.Column("state", sa.String(120), nullable=False),
        sa.Column("district", sa.String(120), nullable=False),
    )


def upgrade() -> None:
    op.add_column("conversations", sa.Column("negotiation_revision", sa.BigInteger(), nullable=False, server_default="0"))
    op.add_column("conversations", sa.Column("negotiated_at", sa.DateTime(timezone=True)))
    op.create_table(
        "offers",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("conversation_id", sa.String(36), sa.ForeignKey("conversations.id"), nullable=False),
        sa.Column("author_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("submission_key", sa.String(36), nullable=False),
        sa.Column("counter_to_id", sa.String(36), sa.ForeignKey("offers.id")),
        sa.Column("status", sa.String(12), nullable=False),
        *terms(),
        sa.Column("buyer_confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("seller_confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("conversation_id", "author_id", "submission_key", name="uq_offer_submission"),
        sa.CheckConstraint(
            "status IN ('Pending', 'Accepted', 'Rejected', 'Withdrawn', 'Countered', 'Confirmed')",
            name="ck_offer_status",
        ),
        sa.CheckConstraint("area > 0 AND price_per_unit > 0 AND total_value > 0", name="ck_offer_positive_terms"),
    )
    op.create_index(
        "uq_offer_open_conversation", "offers", ["conversation_id"], unique=True,
        postgresql_where=sa.text("status IN ('Pending', 'Accepted')"),
    )
    op.create_index("ix_offer_history", "offers", ["conversation_id", sa.text("created_at DESC"), sa.text("id DESC")])
    op.create_table(
        "deals",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("offer_id", sa.String(36), sa.ForeignKey("offers.id"), nullable=False, unique=True),
        sa.Column("conversation_id", sa.String(36), sa.ForeignKey("conversations.id"), nullable=False, unique=True),
        sa.Column("property_id", sa.String(64), sa.ForeignKey("properties.id"), nullable=False, unique=True),
        sa.Column("property_title", sa.String(160), nullable=False),
        *terms(),
        sa.Column("commission_per_party", sa.Numeric(34, 2), nullable=False),
        sa.Column("combined_commission", sa.Numeric(34, 2), nullable=False),
        sa.Column("buyer_confirmed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("seller_confirmed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("area > 0 AND price_per_unit > 0 AND total_value > 0", name="ck_deal_positive_terms"),
        sa.CheckConstraint(
            "commission_per_party >= 0 AND combined_commission = 2 * commission_per_party",
            name="ck_deal_commission",
        ),
    )
    op.execute("""
        CREATE FUNCTION propown_protect_deal_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'Confirmed deal snapshots are immutable' USING ERRCODE = '55000';
        END;
        $$
    """)
    op.execute("""
        CREATE TRIGGER protect_deal_snapshot BEFORE UPDATE OR DELETE ON deals
        FOR EACH ROW EXECUTE FUNCTION propown_protect_deal_snapshot()
    """)


def downgrade() -> None:
    op.drop_table("deals")
    op.execute("DROP FUNCTION propown_protect_deal_snapshot()")
    op.drop_table("offers")
    op.drop_column("conversations", "negotiated_at")
    op.drop_column("conversations", "negotiation_revision")
