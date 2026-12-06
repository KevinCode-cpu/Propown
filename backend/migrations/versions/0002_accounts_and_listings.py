"""Add verified accounts and seller-owned listing data."""

import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geometry

revision = "0002_accounts_and_listings"
down_revision = "0001_property_catalog"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("firebase_uid", sa.String(128), unique=True, nullable=False),
        sa.Column("mobile", sa.String(16), nullable=False),
        sa.Column("name", sa.String(120), nullable=False, server_default=""),
        sa.Column("state", sa.String(120), nullable=False, server_default=""),
        sa.Column("district", sa.String(120), nullable=False, server_default=""),
        sa.Column("locality", sa.String(120), nullable=False, server_default=""),
        sa.Column("unit", sa.String(24), nullable=False, server_default="Dismil"),
        sa.Column("active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("registered_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.add_column("properties", sa.Column("owner_id", sa.String(36), nullable=True))
    op.create_foreign_key("fk_properties_owner", "properties", "users", ["owner_id"], ["id"])
    op.create_index("ix_properties_owner_id", "properties", ["owner_id"])
    op.create_table(
        "property_private_locations",
        sa.Column("property_id", sa.String(64), sa.ForeignKey("properties.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("exact_location", Geometry("POINT", srid=4326, spatial_index=False), nullable=False),
        sa.Column("boundary", Geometry("POLYGON", srid=4326, spatial_index=False)),
        sa.Column("declared_at", sa.DateTime(timezone=True)),
    )
    op.create_table(
        "property_photos",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("property_id", sa.String(64), sa.ForeignKey("properties.id", ondelete="CASCADE"), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("image", sa.LargeBinary(), nullable=False),
    )
    op.create_index("ix_property_photos_property_id", "property_photos", ["property_id"])


def downgrade() -> None:
    op.drop_table("property_photos")
    op.drop_table("property_private_locations")
    op.drop_index("ix_properties_owner_id", table_name="properties")
    op.drop_constraint("fk_properties_owner", "properties", type_="foreignkey")
    op.drop_column("properties", "owner_id")
    op.drop_table("users")
