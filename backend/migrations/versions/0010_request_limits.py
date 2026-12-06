"""Persist per-account request limits across API workers."""
import sqlalchemy as sa
from alembic import op

revision = "0010_request_limits"
down_revision = "0009_administration"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "account_request_limits",
        sa.Column("account_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("scope", sa.String(16), primary_key=True),
        sa.Column("window", sa.BigInteger(), nullable=False),
        sa.Column("used", sa.Integer(), nullable=False),
        sa.CheckConstraint("used > 0", name="ck_account_request_limits_used"),
    )


def downgrade():
    op.drop_table("account_request_limits")
