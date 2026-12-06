"""Let each listing photo use PostgreSQL or private object storage."""
import sqlalchemy as sa
from alembic import op

revision = "0011_photo_objects"
down_revision = "0010_request_limits"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("property_photos", sa.Column("object_key", sa.String(128)))
    op.alter_column("property_photos", "image", existing_type=sa.LargeBinary(), nullable=True)
    op.create_unique_constraint("uq_property_photo_object", "property_photos", ["object_key"])
    op.create_check_constraint(
        "ck_property_photo_storage", "property_photos", "num_nonnulls(image, object_key) = 1",
    )


def downgrade():
    # Restoring NOT NULL requires moving remote photographs back into the database first.
    op.alter_column("property_photos", "image", existing_type=sa.LargeBinary(), nullable=False)
    op.drop_constraint("ck_property_photo_storage", "property_photos", type_="check")
    op.drop_constraint("uq_property_photo_object", "property_photos", type_="unique")
    op.drop_column("property_photos", "object_key")
