"""Record verified commissions and authorize private contact access."""

import sqlalchemy as sa
from alembic import op

revision = "0006_payments"
down_revision = "0005_negotiation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "commission_payments",
        sa.Column("deal_id", sa.String(36), sa.ForeignKey("deals.id"), primary_key=True),
        sa.Column("party", sa.String(6), primary_key=True),
        sa.Column("provider", sa.String(16), nullable=False),
        sa.Column("order_id", sa.String(64), nullable=False, unique=True),
        sa.Column("payment_id", sa.String(64), unique=True),
        sa.Column("amount_paise", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("verified_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("party IN ('buyer', 'seller')", name="ck_commission_party"),
        sa.CheckConstraint("provider IN ('local_test', 'razorpay_test')", name="ck_commission_provider"),
        sa.CheckConstraint("amount_paise >= 100", name="ck_commission_gateway_minimum"),
        sa.CheckConstraint(
            "status IN ('PROCESSING', 'FAILED', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')",
            name="ck_commission_status",
        ),
        sa.CheckConstraint(
            "status <> 'PAID' OR (payment_id IS NOT NULL AND verified_at IS NOT NULL)",
            name="ck_commission_verified",
        ),
    )
    op.create_table(
        "contact_unlocks",
        sa.Column("deal_id", sa.String(36), sa.ForeignKey("deals.id"), primary_key=True),
        sa.Column("provider", sa.String(16), nullable=False),
        sa.Column("unlocked_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("provider IN ('local_test', 'razorpay_test')", name="ck_unlock_provider"),
    )
    op.create_table(
        "payment_webhook_events",
        sa.Column("event_id", sa.String(128), primary_key=True),
        sa.Column("body_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("order_id", sa.String(64), sa.ForeignKey("commission_payments.order_id"), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    # Keep dependent reservations consistent when removing the unlock ledger.
    op.execute("""
        UPDATE properties SET status = 'Inactive'
        FROM deals JOIN contact_unlocks ON contact_unlocks.deal_id = deals.id
        WHERE properties.id = deals.property_id AND properties.status = 'Reserved'
    """)
    op.drop_table("payment_webhook_events")
    op.drop_table("contact_unlocks")
    op.drop_table("commission_payments")
