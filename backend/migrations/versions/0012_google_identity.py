"""Allow a verified Google email as an account contact."""
import sqlalchemy as sa
from alembic import op

revision = "0012_google_identity"
down_revision = "0011_photo_objects"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("email", sa.String(254)))
    op.alter_column("users", "mobile", existing_type=sa.String(16), nullable=True)
    op.create_check_constraint("ck_user_verified_contact", "users", "mobile IS NOT NULL OR email IS NOT NULL")


def downgrade():
    # Google-only accounts need a verified mobile number before this constraint can be restored.
    op.alter_column("users", "mobile", existing_type=sa.String(16), nullable=False)
    op.drop_constraint("ck_user_verified_contact", "users", type_="check")
    op.drop_column("users", "email")
