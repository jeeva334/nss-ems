from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.constants import ADMIN, MANAGER, SUPERVISOR
from app.db.session import get_db
from app.models import User
from app.schemas.message import (AttachmentListOut, ConversationCreateIn, ConversationListOut,
                                 MarkReadIn, MarkReadOut, MessagePageOut, MessageOut, UnreadCountOut)
from app.services import message_service

router = APIRouter(prefix="/messages", tags=["messages"])
message_roles = require_roles(ADMIN, MANAGER, SUPERVISOR)


@router.get("/contacts")
def list_contacts(q: str | None = Query(default=None, max_length=100),
                 db: Session = Depends(get_db), actor: User = Depends(message_roles)):
    return {"items": message_service.list_contacts(db, actor, q)}


@router.get("/conversations", response_model=ConversationListOut)
def list_conversations(db: Session = Depends(get_db), actor: User = Depends(message_roles)):
    return message_service.list_conversations(db, actor)


@router.post("/conversations", response_model=dict, status_code=200)
def create_or_open_conversation(data: ConversationCreateIn,
                                db: Session = Depends(get_db), actor: User = Depends(message_roles)):
    return message_service.create_or_open_conversation(db, actor, data.recipient_user_id)


@router.get("/unread-count", response_model=UnreadCountOut)
def unread_count(db: Session = Depends(get_db), actor: User = Depends(message_roles)):
    return message_service.unread_count(db, actor)


@router.get("/conversations/{conversation_id}/messages", response_model=MessagePageOut)
def list_messages(conversation_id: int,
                  before_id: int | None = Query(default=None, gt=0),
                  limit: int = Query(default=50, ge=1, le=100),
                  q: str | None = Query(default=None, max_length=100),
                  db: Session = Depends(get_db), actor: User = Depends(message_roles)):
    return message_service.list_messages(db, actor, conversation_id, before_id=before_id, limit=limit, q=q)


@router.post("/conversations/{conversation_id}/messages", response_model=MessageOut, status_code=201)
def send_message(conversation_id: int,
                 content: str = Form(default="", max_length=4000),
                 client_nonce: UUID = Form(),
                 files: list[UploadFile] = File(default=[]),
                 db: Session = Depends(get_db), actor: User = Depends(message_roles)):
    return message_service.send_message(db, actor, conversation_id, content, str(client_nonce), files)


@router.post("/conversations/{conversation_id}/read", response_model=MarkReadOut)
def mark_read(conversation_id: int, data: MarkReadIn = MarkReadIn(),
              db: Session = Depends(get_db), actor: User = Depends(message_roles)):
    return message_service.mark_read(db, actor, conversation_id, data.through_message_id)


@router.get("/conversations/{conversation_id}/attachments", response_model=AttachmentListOut)
def list_attachments(conversation_id: int,
                     kind: str = Query(default="all", pattern="^(all|files|media)$"),
                     db: Session = Depends(get_db), actor: User = Depends(message_roles)):
    return message_service.list_attachments(db, actor, conversation_id, kind)


@router.get("/conversations/{conversation_id}/attachments/{attachment_id}/download")
def download_attachment(conversation_id: int, attachment_id: int,
                        db: Session = Depends(get_db), actor: User = Depends(message_roles)):
    attachment, path = message_service.attachment_for_download(db, actor, conversation_id, attachment_id)
    return FileResponse(path, filename=attachment.original_filename, media_type=attachment.mime_type,
                        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"})
