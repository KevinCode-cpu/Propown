from geoalchemy2 import Geography, Geometry
from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Column,
    Computed,
    Date,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    LargeBinary,
    MetaData,
    Numeric,
    String,
    Table,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY

metadata = MetaData()

users = Table(
    "users",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("firebase_uid", String(128), unique=True, nullable=False),
    Column("mobile", String(16)),
    Column("email", String(254)),
    Column("name", String(120), nullable=False, server_default=""),
    Column("state", String(120), nullable=False, server_default=""),
    Column("district", String(120), nullable=False, server_default=""),
    Column("locality", String(120), nullable=False, server_default=""),
    Column("unit", String(24), nullable=False, server_default="Dismil"),
    Column("active", Boolean, nullable=False, server_default="true"),
    Column("registered_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    CheckConstraint("mobile IS NOT NULL OR email IS NOT NULL", name="ck_user_verified_contact"),
)

account_request_limits = Table(
    "account_request_limits", metadata,
    Column("account_id", ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("scope", String(16), primary_key=True),
    Column("window", BigInteger, nullable=False),
    Column("used", Integer, nullable=False),
    CheckConstraint("used > 0", name="ck_account_request_limits_used"),
)

# The public map uses a district-scale point. Exact locations live in a separate table.
properties = Table(
    "properties",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("owner_id", String(36), ForeignKey("users.id"), index=True),
    Column("title", String(160), nullable=False),
    Column("category", String(32), nullable=False),
    Column("locality", String(120), nullable=False),
    Column("district", String(120), nullable=False),
    Column("state", String(120), nullable=False),
    Column("area", Numeric(18, 4), nullable=False),
    Column("unit", String(24), nullable=False),
    Column("price_per_unit", Numeric(18, 2), nullable=False),
    Column("status", String(24), nullable=False),
    Column("description", Text, nullable=False),
    Column("road", String(160), nullable=False),
    Column("features", ARRAY(String(120)), nullable=False),
    Column("photos", ARRAY(Text), nullable=False),
    Column("latitude", Numeric(3, 1), nullable=False),
    Column("longitude", Numeric(4, 1), nullable=False),
    Column(
        "public_location",
        Geography(geometry_type="POINT", srid=4326, spatial_index=False),
        Computed("ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography", persisted=True),
    ),
    Column("admin_hidden", Boolean, nullable=False, server_default="false"),
    Column("availability_checked_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("confirmed", Date, nullable=False),
    Column("published", Date, nullable=False),
    CheckConstraint("area > 0 AND price_per_unit > 0", name="ck_properties_positive_values"),
    CheckConstraint("latitude BETWEEN -90 AND 90", name="ck_properties_latitude"),
    CheckConstraint("longitude BETWEEN -180 AND 180", name="ck_properties_longitude"),
    CheckConstraint(
        "status IN ('Draft', 'Available', 'Negotiating', 'Reserved', "
        "'Awaiting Confirmation', 'Sold', 'Inactive', 'Withdrawn')",
        name="ck_properties_status",
    ),
    CheckConstraint(
        "unit IN ('Dismil', 'Katha', 'Bigha', 'Acre', 'Square Feet', 'Square Metre', 'Hectare')",
        name="ck_properties_unit",
    ),
)

private_locations = Table(
    "property_private_locations",
    metadata,
    Column("property_id", ForeignKey("properties.id", ondelete="CASCADE"), primary_key=True),
    Column("exact_location", Geometry("POINT", srid=4326, spatial_index=False), nullable=False),
    Column("boundary", Geometry("POLYGON", srid=4326, spatial_index=False)),
    Column("declared_at", DateTime(timezone=True)),
)

saved_properties = Table(
    "saved_properties", metadata,
    Column("user_id", ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("property_id", ForeignKey("properties.id", ondelete="CASCADE"), primary_key=True, index=True),
    Column("saved_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)
Index("ix_saved_properties_recent", saved_properties.c.user_id, saved_properties.c.saved_at.desc(),
      saved_properties.c.property_id.desc())

recently_viewed_properties = Table(
    "recently_viewed_properties", metadata,
    Column("user_id", ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("property_id", ForeignKey("properties.id", ondelete="CASCADE"), primary_key=True, index=True),
    Column("viewed_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)
Index("ix_recently_viewed_properties_recent", recently_viewed_properties.c.user_id,
      recently_viewed_properties.c.viewed_at.desc(), recently_viewed_properties.c.property_id.desc())

property_photos = Table(
    "property_photos",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("property_id", ForeignKey("properties.id", ondelete="CASCADE"), index=True, nullable=False),
    Column("position", Integer, nullable=False),
    Column("image", LargeBinary),
    Column("object_key", String(128)),
    UniqueConstraint("object_key", name="uq_property_photo_object"),
    CheckConstraint("num_nonnulls(image, object_key) = 1", name="ck_property_photo_storage"),
)

interest_requests = Table(
    "interest_requests",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("property_id", ForeignKey("properties.id"), nullable=False),
    Column("buyer_id", ForeignKey("users.id"), nullable=False),
    Column("seller_id", ForeignKey("users.id"), nullable=False),
    Column("submission_key", String(36), nullable=False),
    Column("status", String(12), nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    UniqueConstraint("buyer_id", "submission_key", name="uq_interest_buyer_submission"),
    CheckConstraint("buyer_id <> seller_id", name="ck_interest_distinct_participants"),
    CheckConstraint(
        "status IN ('Pending', 'Accepted', 'Rejected', 'Withdrawn', 'Closed')",
        name="ck_interest_status",
    ),
)
Index(
    "uq_interest_open_buyer_property",
    interest_requests.c.buyer_id,
    interest_requests.c.property_id,
    unique=True,
    postgresql_where=interest_requests.c.status.in_(["Pending", "Accepted"]),
)
Index("ix_interest_seller_inbox", interest_requests.c.seller_id, interest_requests.c.updated_at.desc())
Index("ix_interest_property", interest_requests.c.property_id)

conversations = Table(
    "conversations",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("request_id", ForeignKey("interest_requests.id"), unique=True, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("negotiation_revision", BigInteger(), nullable=False, server_default="0"),
    Column("negotiated_at", DateTime(timezone=True)),
)

messages = Table(
    "messages",
    metadata,
    Column("id", BigInteger, Identity(), primary_key=True),
    Column("conversation_id", ForeignKey("conversations.id"), nullable=False),
    Column("sender_id", ForeignKey("users.id"), nullable=False),
    Column("submission_key", String(36), nullable=False),
    Column("text", Text, nullable=False),
    Column("moderated_at", DateTime(timezone=True)),
    Column("sent_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    UniqueConstraint("conversation_id", "sender_id", "submission_key", name="uq_chat_message_submission"),
    CheckConstraint("char_length(text) BETWEEN 1 AND 2000", name="ck_chat_message_length"),
)
Index("ix_messages_conversation_id", messages.c.conversation_id, messages.c.id)

conversation_reads = Table(
    "conversation_reads",
    metadata,
    Column("conversation_id", ForeignKey("conversations.id"), primary_key=True),
    Column("user_id", ForeignKey("users.id"), primary_key=True),
    Column("through_id", ForeignKey("messages.id"), nullable=False),
)

offers = Table(
    "offers",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("conversation_id", ForeignKey("conversations.id"), nullable=False),
    Column("author_id", ForeignKey("users.id"), nullable=False),
    Column("submission_key", String(36), nullable=False),
    Column("counter_to_id", ForeignKey("offers.id")),
    Column("status", String(12), nullable=False),
    Column("area", Numeric(18, 4), nullable=False),
    Column("unit", String(24), nullable=False),
    Column("price_per_unit", Numeric(18, 2), nullable=False),
    Column("total_value", Numeric(34, 2), nullable=False),
    Column("square_metres_per_unit", Numeric(18, 9)),
    Column("state", String(120), nullable=False),
    Column("district", String(120), nullable=False),
    Column("buyer_confirmed_at", DateTime(timezone=True)),
    Column("seller_confirmed_at", DateTime(timezone=True)),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    UniqueConstraint("conversation_id", "author_id", "submission_key", name="uq_offer_submission"),
    CheckConstraint(
        "status IN ('Pending', 'Accepted', 'Rejected', 'Withdrawn', 'Countered', 'Confirmed')",
        name="ck_offer_status",
    ),
    CheckConstraint("area > 0 AND price_per_unit > 0 AND total_value > 0", name="ck_offer_positive_terms"),
)
Index(
    "uq_offer_open_conversation", offers.c.conversation_id, unique=True,
    postgresql_where=offers.c.status.in_(["Pending", "Accepted"]),
)
Index("ix_offer_history", offers.c.conversation_id, offers.c.created_at.desc(), offers.c.id.desc())

deals = Table(
    "deals",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("offer_id", ForeignKey("offers.id"), nullable=False, unique=True),
    Column("conversation_id", ForeignKey("conversations.id"), nullable=False, unique=True),
    Column("property_id", ForeignKey("properties.id"), nullable=False),
    Column("property_title", String(160), nullable=False),
    Column("area", Numeric(18, 4), nullable=False),
    Column("unit", String(24), nullable=False),
    Column("price_per_unit", Numeric(18, 2), nullable=False),
    Column("total_value", Numeric(34, 2), nullable=False),
    Column("square_metres_per_unit", Numeric(18, 9)),
    Column("state", String(120), nullable=False),
    Column("district", String(120), nullable=False),
    Column("commission_per_party", Numeric(34, 2), nullable=False),
    Column("combined_commission", Numeric(34, 2), nullable=False),
    Column("buyer_confirmed_at", DateTime(timezone=True), nullable=False),
    Column("seller_confirmed_at", DateTime(timezone=True), nullable=False),
    Column("confirmed_at", DateTime(timezone=True), nullable=False),
    CheckConstraint("area > 0 AND price_per_unit > 0 AND total_value > 0", name="ck_deal_positive_terms"),
    CheckConstraint(
        "commission_per_party >= 0 AND combined_commission = 2 * commission_per_party",
        name="ck_deal_commission",
    ),
)

commission_payments = Table(
    "commission_payments",
    metadata,
    Column("deal_id", ForeignKey("deals.id"), primary_key=True),
    Column("party", String(6), primary_key=True),
    Column("provider", String(16), nullable=False),
    Column("order_id", String(64), nullable=False, unique=True),
    Column("payment_id", String(64), unique=True),
    Column("bank_reference", String(12)),
    Column("amount_paise", BigInteger(), nullable=False),
    Column("status", String(24), nullable=False),
    Column("verified_at", DateTime(timezone=True)),
    CheckConstraint("party IN ('buyer', 'seller')", name="ck_commission_party"),
    CheckConstraint("provider IN ('local_test', 'razorpay_test', 'razorpay_live', 'manual_upi')", name="ck_commission_provider"),
    CheckConstraint(
        "bank_reference IS NULL OR (provider = 'manual_upi' AND bank_reference ~ '^[0-9]{12}$')",
        name="ck_commission_bank_reference",
    ),
    CheckConstraint("amount_paise >= 100", name="ck_commission_gateway_minimum"),
    CheckConstraint(
        "status IN ('PROCESSING', 'FAILED', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')",
        name="ck_commission_status",
    ),
    CheckConstraint(
        "status <> 'PAID' OR (payment_id IS NOT NULL AND verified_at IS NOT NULL)",
        name="ck_commission_verified",
    ),
)

contact_unlocks = Table(
    "contact_unlocks",
    metadata,
    Column("deal_id", ForeignKey("deals.id"), primary_key=True),
    Column("provider", String(16), nullable=False),
    Column("unlocked_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    CheckConstraint("provider IN ('local_test', 'razorpay_test', 'razorpay_live', 'manual_upi')", name="ck_unlock_provider"),
)

payment_webhook_events = Table(
    "payment_webhook_events",
    metadata,
    Column("event_id", String(128), primary_key=True),
    Column("body_hash", String(64), nullable=False, unique=True),
    Column("order_id", ForeignKey("commission_payments.order_id"), nullable=False),
    Column("received_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

active_deal_listings = Table(
    "active_deal_listings", metadata,
    Column("property_id", ForeignKey("properties.id"), primary_key=True),
    Column("deal_id", ForeignKey("deals.id"), unique=True, nullable=False),
)

deal_resolutions = Table(
    "deal_resolutions", metadata,
    Column("deal_id", ForeignKey("deals.id"), primary_key=True),
    Column("state", String(24), nullable=False),
    Column("policy", String(8), nullable=False),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

refund_tickets = Table(
    "refund_tickets", metadata,
    Column("deal_id", ForeignKey("deals.id"), primary_key=True),
    Column("party", String(6), primary_key=True),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

commission_refunds = Table(
    "commission_refunds", metadata,
    Column("id", String(36), primary_key=True),
    Column("payment_id", ForeignKey("commission_payments.payment_id"), unique=True, nullable=False),
    Column("original_paise", BigInteger(), nullable=False),
    Column("deduction_paise", BigInteger(), nullable=False),
    Column("amount_paise", BigInteger(), nullable=False),
    Column("status", String(12), nullable=False),
    Column("provider_ref", String(64), unique=True),
    Column("next_check", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

property_status_history = Table(
    "property_status_history", metadata,
    Column("id", BigInteger, Identity(), primary_key=True),
    Column("property_id", ForeignKey("properties.id"), nullable=False),
    Column("previous_status", String(24)),
    Column("status", String(24), nullable=False),
    Column("reason", String(32), nullable=False),
    Column("actor_id", ForeignKey("users.id")),
    Column("happened_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

interest_notifications = Table(
    "interest_notifications",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("recipient_id", ForeignKey("users.id"), nullable=False),
    Column("request_id", ForeignKey("interest_requests.id")),
    Column("property_id", ForeignKey("properties.id")),
    Column("last_reminded_at", DateTime(timezone=True)),
    Column("reminder_count", Integer(), nullable=False, server_default="0"),
    Column("closed_at", DateTime(timezone=True)),
    Column("answer", String(16)),
    Column("resulting_status", String(24)),
    Column("event", String(12), nullable=False),
    Column("read_at", DateTime(timezone=True)),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    UniqueConstraint("request_id", "event", name="uq_interest_notification_event"),
    CheckConstraint(
        "event IN ('Pending','Accepted','Rejected','Withdrawn','Closed','RefundTicket','DealClosed','RefundReview','Availability')",
        name="ck_interest_notification_event",
    ),
)
Index(
    "ix_interest_notifications_inbox",
    interest_notifications.c.recipient_id,
    interest_notifications.c.created_at.desc(),
)

user_roles = Table(
    "user_roles", metadata,
    Column("user_id", ForeignKey("users.id"), primary_key=True),
    Column("role", String(16), primary_key=True),
)

admin_audit_logs = Table(
    "admin_audit_logs", metadata,
    Column("id", BigInteger, Identity(), primary_key=True),
    Column("actor_id", ForeignKey("users.id")),
    Column("action", String(32), nullable=False),
    Column("target_id", String(64), nullable=False),
    Column("reason", String(1000), nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

reports = Table(
    "reports", metadata,
    Column("id", String(36), primary_key=True),
    Column("reporter_id", ForeignKey("users.id"), nullable=False),
    Column("property_id", ForeignKey("properties.id")),
    Column("conversation_id", ForeignKey("conversations.id")),
    Column("reported_user_id", ForeignKey("users.id")),
    Column("message_id", ForeignKey("messages.id")),
    Column("category", String(24), nullable=False),
    Column("details", String(1000), nullable=False),
    Column("state", String(12), nullable=False, server_default="Open"),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

deal_disputes = Table(
    "deal_disputes", metadata,
    Column("id", String(36), primary_key=True),
    Column("deal_id", ForeignKey("deals.id"), nullable=False),
    Column("reporter_id", ForeignKey("users.id"), nullable=False),
    Column("details", String(1000), nullable=False),
    Column("state", String(12), nullable=False, server_default="Open"),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

moderation_events = Table(
    "moderation_events", metadata,
    Column("id", BigInteger, Identity(), primary_key=True),
    Column("conversation_id", ForeignKey("conversations.id"), nullable=False),
    Column("sender_id", ForeignKey("users.id"), nullable=False),
    Column("submission_key", String(36), nullable=False),
    Column("event", String(24), nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    UniqueConstraint("conversation_id", "sender_id", "submission_key"),
)

Index(
    "ix_properties_public_location",
    properties.c.public_location,
    postgresql_using="gist",
    postgresql_where=properties.c.status == "Available",
)
Index(
    "ix_properties_public_recent",
    properties.c.published.desc(),
    properties.c.id,
    postgresql_where=properties.c.status == "Available",
)
