"""Track cancellation decisions and durable commission refunds."""
from alembic import op

revision = "0007_refunds"
down_revision = "0006_payments"
branch_labels = None
depends_on = None


def constraints(providers, events):
    for table, name in (("commission_payments", "ck_commission_provider"), ("contact_unlocks", "ck_unlock_provider")):
        op.drop_constraint(name, table, type_="check")
        op.create_check_constraint(name, table, f"provider IN ({providers})")
    op.drop_constraint("ck_interest_notification_event", "interest_notifications", type_="check")
    op.create_check_constraint("ck_interest_notification_event", "interest_notifications", f"event IN ({events})")


old_providers = "'local_test','razorpay_test'"
old_events = "'Pending','Accepted','Rejected','Withdrawn','Closed'"


def upgrade() -> None:
    op.execute("""
        CREATE TABLE active_deal_listings (
            property_id varchar(64) PRIMARY KEY REFERENCES properties(id),
            deal_id varchar(36) UNIQUE NOT NULL REFERENCES deals(id)
        )
    """)
    op.execute("INSERT INTO active_deal_listings SELECT property_id, id FROM deals")
    op.drop_constraint("deals_property_id_key", "deals", type_="unique")
    op.execute("""
        CREATE TABLE deal_resolutions (
            deal_id varchar(36) PRIMARY KEY REFERENCES deals(id),
            state varchar(24) NOT NULL CHECK (state IN ('AWAITING_OTHER_PARTY','CANCELLED','REVIEW')),
            policy varchar(8) NOT NULL CHECK (policy IN ('FULL','MUTUAL','REVIEW')),
            updated_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    op.execute("""
        CREATE TABLE refund_tickets (
            deal_id varchar(36) NOT NULL REFERENCES deals(id),
            party varchar(6) NOT NULL CHECK (party IN ('buyer','seller')),
            created_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (deal_id, party)
        )
    """)
    op.execute("""
        CREATE TABLE commission_refunds (
            id varchar(36) PRIMARY KEY,
            payment_id varchar(64) UNIQUE NOT NULL REFERENCES commission_payments(payment_id),
            original_paise bigint NOT NULL,
            deduction_paise bigint NOT NULL CHECK (deduction_paise >= 0),
            amount_paise bigint NOT NULL CHECK (amount_paise > 0 AND amount_paise + deduction_paise = original_paise),
            status varchar(12) NOT NULL CHECK (status IN ('QUEUED','PENDING','PROCESSED','FAILED','REVIEW')),
            provider_ref varchar(64) UNIQUE,
            next_check timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    op.execute("CREATE INDEX ix_refunds_due ON commission_refunds(next_check) WHERE status IN ('QUEUED','PENDING')")
    constraints(old_providers + ",'razorpay_live'", old_events + ",'RefundTicket','DealClosed','RefundReview'")


def downgrade() -> None:
    op.execute("""DO $$ BEGIN IF EXISTS (SELECT 1 FROM deal_resolutions) THEN
        RAISE EXCEPTION 'Archive cancellation and refund records before downgrading'; END IF; END $$""")
    op.create_unique_constraint("deals_property_id_key", "deals", ["property_id"])
    constraints(old_providers, old_events)
    for table in ("commission_refunds", "refund_tickets", "deal_resolutions", "active_deal_listings"):
        op.drop_table(table)
