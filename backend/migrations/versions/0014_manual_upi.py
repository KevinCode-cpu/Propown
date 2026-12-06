"""Track manually verified UPI commissions."""

import sqlalchemy as sa
from alembic import op

revision = "0014_manual_upi"
down_revision = "0013_trigger_search_path"
branch_labels = None
depends_on = None


def change_providers(include_manual: bool) -> None:
    providers = "'local_test', 'razorpay_test', 'razorpay_live'"
    if include_manual:
        providers += ", 'manual_upi'"
    for table, constraint in (
        ("commission_payments", "ck_commission_provider"),
        ("contact_unlocks", "ck_unlock_provider"),
    ):
        op.drop_constraint(constraint, table, type_="check")
        op.create_check_constraint(constraint, table, f"provider IN ({providers})")


def upgrade() -> None:
    change_providers(include_manual=True)
    op.add_column("commission_payments", sa.Column("bank_reference", sa.String(12)))
    op.create_check_constraint(
        "ck_commission_bank_reference", "commission_payments",
        "bank_reference IS NULL OR (provider = 'manual_upi' AND bank_reference ~ '^[0-9]{12}$')",
    )


def downgrade() -> None:
    # The original constraints refuse a downgrade once the manual ledger has records.
    change_providers(include_manual=False)
    op.drop_constraint("ck_commission_bank_reference", "commission_payments", type_="check")
    op.drop_column("commission_payments", "bank_reference")
