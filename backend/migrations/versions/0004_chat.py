"""Persist private chat messages and read receipts."""

import sqlalchemy as sa
from alembic import op

revision = "0004_chat"
down_revision = "0003_interest_requests"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "messages",
        sa.Column("id", sa.BigInteger(), sa.Identity(), primary_key=True),
        sa.Column("conversation_id", sa.String(36), sa.ForeignKey("conversations.id"), nullable=False),
        sa.Column("sender_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("submission_key", sa.String(36), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("conversation_id", "sender_id", "submission_key", name="uq_chat_message_submission"),
        sa.CheckConstraint("char_length(text) BETWEEN 1 AND 2000", name="ck_chat_message_length"),
    )
    op.create_index("ix_messages_conversation_id", "messages", ["conversation_id", "id"])
    op.create_table(
        "conversation_reads",
        sa.Column("conversation_id", sa.String(36), sa.ForeignKey("conversations.id"), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("through_id", sa.BigInteger(), sa.ForeignKey("messages.id"), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("conversation_reads")
    op.drop_table("messages")
