"""Enable PostGIS and create the public listing catalog."""

import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geography
from sqlalchemy.dialects.postgresql import ARRAY

revision = "0001_property_catalog"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
    op.create_table(
        "properties",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("category", sa.String(32), nullable=False),
        sa.Column("locality", sa.String(120), nullable=False),
        sa.Column("district", sa.String(120), nullable=False),
        sa.Column("state", sa.String(120), nullable=False),
        sa.Column("area", sa.Numeric(18, 4), nullable=False),
        sa.Column("unit", sa.String(24), nullable=False),
        sa.Column("price_per_unit", sa.Numeric(18, 2), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("road", sa.String(160), nullable=False),
        sa.Column("features", ARRAY(sa.String(120)), nullable=False),
        sa.Column("photos", ARRAY(sa.Text()), nullable=False),
        sa.Column("latitude", sa.Numeric(3, 1), nullable=False),
        sa.Column("longitude", sa.Numeric(4, 1), nullable=False),
        sa.Column(
            "public_location",
            Geography(geometry_type="POINT", srid=4326, spatial_index=False),
            sa.Computed("ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography", persisted=True),
        ),
        sa.Column("confirmed", sa.Date(), nullable=False),
        sa.Column("published", sa.Date(), nullable=False),
        sa.CheckConstraint("area > 0 AND price_per_unit > 0", name="ck_properties_positive_values"),
        sa.CheckConstraint("latitude BETWEEN -90 AND 90", name="ck_properties_latitude"),
        sa.CheckConstraint("longitude BETWEEN -180 AND 180", name="ck_properties_longitude"),
        sa.CheckConstraint(
            "status IN ('Draft', 'Available', 'Negotiating', 'Reserved', "
            "'Awaiting Confirmation', 'Sold', 'Inactive', 'Withdrawn')",
            name="ck_properties_status",
        ),
        sa.CheckConstraint(
            "unit IN ('Dismil', 'Katha', 'Bigha', 'Acre', 'Square Feet', 'Square Metre', 'Hectare')",
            name="ck_properties_unit",
        ),
    )
    public_only = sa.text("status = 'Available'")
    op.create_index(
        "ix_properties_public_location", "properties", ["public_location"],
        postgresql_using="gist", postgresql_where=public_only,
    )
    op.create_index(
        "ix_properties_public_recent", "properties", [sa.text("published DESC"), "id"],
        postgresql_where=public_only,
    )


def downgrade() -> None:
    op.drop_table("properties")
