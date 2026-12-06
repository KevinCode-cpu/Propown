from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ChatMessage(BaseModel):
    id: int
    text: str
    moderated: bool = False
    mine: bool
    sent_at: datetime


class NewMessage(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    submission_key: UUID
    text: str = Field(strict=True, min_length=1, max_length=2000)


class ReadReceipt(BaseModel):
    model_config = ConfigDict(extra="forbid")

    through_id: int = Field(gt=0, le=2**53 - 1)


class History(BaseModel):
    closed: bool
    items: list[ChatMessage]
    next_before_id: int | None
    read_through: int
    peer_read_through: int


class InboxConversation(BaseModel):
    id: str
    property_title: str
    counterpart: Literal["Buyer", "Seller"]
    activity_at: datetime
    unread: int


class SocketAuth(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=1, max_length=8192)
