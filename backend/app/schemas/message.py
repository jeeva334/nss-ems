from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class ConversationCreateIn(BaseModel):
    recipient_user_id: int = Field(gt=0)


class ContactOut(BaseModel):
    user_id: int
    full_name: str
    role: str
    context: str | None = None


class AttachmentOut(BaseModel):
    id: int
    original_filename: str
    mime_type: str
    size_bytes: int
    download_url: str
    is_image: bool


class MessageOut(BaseModel):
    id: int
    conversation_id: int
    content: str
    created_at: datetime
    sender_id: int
    sender_name: str
    sender_role: str
    is_read: bool
    attachments: list[AttachmentOut]


class ConversationOut(BaseModel):
    id: int
    participant: ContactOut
    last_message: dict | None = None
    unread_count: int = 0


class ConversationListOut(BaseModel):
    items: list[ConversationOut]
    total: int
    total_unread: int
    unread_conversations: int


class MessagePageOut(BaseModel):
    items: list[MessageOut]
    has_more: bool
    next_before_id: int | None = None


class UnreadCountOut(BaseModel):
    total_unread: int
    unread_conversations: int


class MarkReadOut(BaseModel):
    read_through_id: int | None
    unread_count: int


class MarkReadIn(BaseModel):
    through_message_id: int | None = Field(default=None, gt=0)


class AttachmentListOut(BaseModel):
    items: list[AttachmentOut]
    total: int


class AttachmentRecordOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    original_filename: str
    mime_type: str
    size_bytes: int
    created_at: datetime
