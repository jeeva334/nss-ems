import io
import re
import uuid
import zipfile
from collections import defaultdict
from pathlib import Path

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.core.constants import ACTIVE, ADMIN, MANAGER, SUPERVISOR
from app.core.errors import AppError
from app.core.config import get_settings
from app.models import (Client, Conversation, ConversationParticipant, Message, MessageAttachment,
                        SupervisorAssignment, User)
from app.core.rate_limit import limiter
from app.services import audit_service
from app.services.db_guard import conflict_guard

_ALLOWED_ROLES = {ADMIN, MANAGER, SUPERVISOR}
_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
_MIME_BY_EXTENSION = {
    ".pdf": "application/pdf",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".doc": "application/msword",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}
_SAFE_FILENAME = re.compile(r"[\x00-\x1f\x7f]")


def _check_active_actor(actor: User) -> None:
    if actor.role not in _ALLOWED_ROLES or actor.status != ACTIVE:
        raise AppError(403, "forbidden", "You do not have permission to use messages.")


def _contact_ids_query(actor: User):
    if actor.role == ADMIN:
        return select(User.id).where(User.role.in_((MANAGER, SUPERVISOR)), User.status == ACTIVE)
    if actor.role == MANAGER:
        mapped_supervisor = select(SupervisorAssignment.id).where(
            SupervisorAssignment.manager_id == actor.id,
            SupervisorAssignment.supervisor_id == User.id,
        ).exists()
        return select(User.id).where(
            User.status == ACTIVE,
            or_(User.role == ADMIN, and_(User.role == SUPERVISOR, mapped_supervisor)),
        )
    mapped_manager = select(SupervisorAssignment.id).where(
        SupervisorAssignment.supervisor_id == actor.id,
        SupervisorAssignment.manager_id == User.id,
    ).exists()
    return select(User.id).where(
        User.status == ACTIVE,
        or_(User.role == ADMIN, and_(User.role == MANAGER, mapped_manager)),
    )


def _can_communicate(db: Session, actor: User, peer: User) -> bool:
    if actor.id == peer.id or actor.status != ACTIVE or peer.status != ACTIVE:
        return False
    if actor.role == ADMIN:
        return peer.role in {MANAGER, SUPERVISOR}
    if peer.role == ADMIN:
        return actor.role in {MANAGER, SUPERVISOR}
    if actor.role == MANAGER and peer.role == SUPERVISOR:
        return db.scalar(select(SupervisorAssignment.id).where(
            SupervisorAssignment.manager_id == actor.id,
            SupervisorAssignment.supervisor_id == peer.id,
        )) is not None
    if actor.role == SUPERVISOR and peer.role == MANAGER:
        return db.scalar(select(SupervisorAssignment.id).where(
            SupervisorAssignment.supervisor_id == actor.id,
            SupervisorAssignment.manager_id == peer.id,
        )) is not None
    return False


def _context_by_contact(db: Session, actor: User, peers: list[User]) -> dict[int, str | None]:
    contexts: dict[int, list[str]] = defaultdict(list)
    peer_ids = [peer.id for peer in peers]
    if not peer_ids:
        return {}
    if actor.role == ADMIN:
        manager_ids = [peer.id for peer in peers if peer.role == MANAGER]
        supervisor_ids = [peer.id for peer in peers if peer.role == SUPERVISOR]
        if manager_ids:
            rows = db.execute(select(Client.manager_id, Client.client_name).where(Client.manager_id.in_(manager_ids))
                              .order_by(Client.client_name)).all()
            for manager_id, client_name in rows:
                contexts[manager_id].append(client_name)
        if supervisor_ids:
            rows = db.execute(select(SupervisorAssignment.supervisor_id, Client.client_name)
                              .outerjoin(Client, Client.id == SupervisorAssignment.client_id)
                              .where(SupervisorAssignment.supervisor_id.in_(supervisor_ids))
                              .order_by(Client.client_name)).all()
            for supervisor_id, client_name in rows:
                if client_name:
                    contexts[supervisor_id].append(client_name)
    elif actor.role == MANAGER:
        rows = db.execute(select(SupervisorAssignment.supervisor_id, Client.client_name)
                          .outerjoin(Client, Client.id == SupervisorAssignment.client_id)
                          .where(SupervisorAssignment.manager_id == actor.id,
                                 SupervisorAssignment.supervisor_id.in_(peer_ids))
                          .order_by(Client.client_name)).all()
        for supervisor_id, client_name in rows:
            if client_name:
                contexts[supervisor_id].append(client_name)
    elif actor.role == SUPERVISOR:
        assignment = db.execute(select(SupervisorAssignment.manager_id, Client.client_name)
                                .outerjoin(Client, Client.id == SupervisorAssignment.client_id)
                                .where(SupervisorAssignment.supervisor_id == actor.id)).first()
        if assignment and assignment.manager_id in peer_ids and assignment.client_name:
            contexts[assignment.manager_id].append(assignment.client_name)
    return {peer.id: (", ".join(dict.fromkeys(contexts[peer.id])) or None) for peer in peers}


def _contact(peer: User, context: str | None = None) -> dict:
    return {"user_id": peer.id, "full_name": peer.full_name, "role": peer.role, "context": context}


def list_contacts(db: Session, actor: User, q: str | None = None) -> list[dict]:
    _check_active_actor(actor)
    stmt = select(User).where(User.id.in_(_contact_ids_query(actor).subquery()))
    if q and q.strip():
        escaped = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        stmt = stmt.where(or_(User.full_name.ilike(pattern, escape="\\"),
                              User.employee_id.ilike(pattern, escape="\\"),
                              User.role.ilike(pattern, escape="\\")))
    peers = db.scalars(stmt.order_by(User.full_name, User.id)).all()
    contexts = _context_by_contact(db, actor, peers)
    return [_contact(peer, contexts.get(peer.id)) for peer in peers]


def _conversation_peer_id(conversation: Conversation, actor: User) -> int:
    if actor.id == conversation.participant_low_id:
        return conversation.participant_high_id
    if actor.id == conversation.participant_high_id:
        return conversation.participant_low_id
    raise AppError(404, "conversation_not_found", "Conversation not found.")


def _conversation_for_user(db: Session, conversation_id: int, actor: User) -> tuple[Conversation, User, ConversationParticipant]:
    _check_active_actor(actor)
    result = db.execute(
        select(Conversation, ConversationParticipant)
        .join(ConversationParticipant, ConversationParticipant.conversation_id == Conversation.id)
        .where(Conversation.id == conversation_id, ConversationParticipant.user_id == actor.id)
    ).first()
    if result is None:
        raise AppError(404, "conversation_not_found", "Conversation not found.")
    conversation, participant = result
    peer_id = _conversation_peer_id(conversation, actor)
    peer = db.get(User, peer_id)
    if peer is None or not _can_communicate(db, actor, peer):
        raise AppError(404, "conversation_not_found", "Conversation not found.")
    return conversation, peer, participant


def _attachment_out(row: MessageAttachment, conversation_id: int) -> dict:
    return {
        "id": row.id,
        "original_filename": row.original_filename,
        "mime_type": row.mime_type,
        "size_bytes": row.size_bytes,
        "download_url": f"/messages/conversations/{conversation_id}/attachments/{row.id}/download",
        "is_image": row.mime_type.startswith("image/"),
    }


def _message_out(message: Message, sender: User, attachments: list[MessageAttachment],
                 peer_read_id: int | None) -> dict:
    return {
        "id": message.id,
        "conversation_id": message.conversation_id,
        "content": message.content,
        "created_at": message.created_at,
        "sender_id": sender.id,
        "sender_name": sender.full_name,
        "sender_role": sender.role,
        "is_read": sender.id != message.sender_id or (peer_read_id is not None and message.id <= peer_read_id),
        "attachments": [_attachment_out(attachment, message.conversation_id) for attachment in attachments],
    }


def _latest_message_map(db: Session, conversation_ids: list[int]) -> dict[int, Message]:
    if not conversation_ids:
        return {}
    ranked = select(
        Message,
        func.row_number().over(
            partition_by=Message.conversation_id,
            order_by=(Message.created_at.desc(), Message.id.desc()),
        ).label("message_rank"),
    ).where(Message.conversation_id.in_(conversation_ids)).subquery()
    return {row.conversation_id: row for row in db.scalars(select(Message).join(
        ranked, ranked.c.id == Message.id).where(ranked.c.message_rank == 1)).all()}


def _unread_map(db: Session, actor: User, conversation_ids: list[int]) -> dict[int, int]:
    if not conversation_ids:
        return {}
    stmt = (select(Message.conversation_id, func.count(Message.id))
            .join(ConversationParticipant, and_(
                ConversationParticipant.conversation_id == Message.conversation_id,
                ConversationParticipant.user_id == actor.id,
            ))
            .where(Message.conversation_id.in_(conversation_ids),
                   Message.sender_id != actor.id,
                   Message.id > func.coalesce(ConversationParticipant.last_read_message_id, 0))
            .group_by(Message.conversation_id))
    return {conversation_id: count for conversation_id, count in db.execute(stmt).all()}


def list_conversations(db: Session, actor: User) -> dict:
    _check_active_actor(actor)
    contacts = list_contacts(db, actor)
    authorized_ids = {contact["user_id"] for contact in contacts}
    rows = db.execute(
        select(Conversation, ConversationParticipant)
        .join(ConversationParticipant, ConversationParticipant.conversation_id == Conversation.id)
        .where(ConversationParticipant.user_id == actor.id)
        .order_by(Conversation.last_message_at.desc().nulls_last(), Conversation.id.desc())
    ).all()
    current = [(conversation, participant) for conversation, participant in rows
               if _conversation_peer_id(conversation, actor) in authorized_ids]
    ids = [conversation.id for conversation, _ in current]
    peer_ids = {_conversation_peer_id(conversation, actor) for conversation, _ in current}
    peer_by_id = {peer.id: peer for peer in db.scalars(select(User).where(User.id.in_(peer_ids))).all()} if peer_ids else {}
    contexts = {contact["user_id"]: contact["context"] for contact in contacts}
    latest = _latest_message_map(db, ids)
    latest_ids = [message.id for message in latest.values()]
    attachment_counts = dict(db.execute(
        select(MessageAttachment.message_id, func.count(MessageAttachment.id))
        .where(MessageAttachment.message_id.in_(latest_ids))
        .group_by(MessageAttachment.message_id)
    ).all()) if latest_ids else {}
    unread = _unread_map(db, actor, ids)
    items = []
    for conversation, _participant in current:
        peer_id = _conversation_peer_id(conversation, actor)
        peer = peer_by_id.get(peer_id)
        if peer is None:
            continue
        message = latest.get(conversation.id)
        items.append({
            "id": conversation.id,
            "participant": _contact(peer, contexts.get(peer.id)),
            "last_message": ({
                "content": message.content,
                "created_at": message.created_at,
                "sender_id": message.sender_id,
                "attachment_count": attachment_counts.get(message.id, 0),
            } if message else None),
            "unread_count": unread.get(conversation.id, 0),
        })
    unread_counts = [item["unread_count"] for item in items]
    return {"items": items, "total": len(items), "total_unread": sum(unread_counts),
            "unread_conversations": sum(count > 0 for count in unread_counts)}


def unread_count(db: Session, actor: User) -> dict:
    _check_active_actor(actor)
    authorized_ids = set(db.scalars(_contact_ids_query(actor)).all())
    rows = db.execute(select(Conversation).join(
        ConversationParticipant, ConversationParticipant.conversation_id == Conversation.id,
    ).where(ConversationParticipant.user_id == actor.id)).scalars().all()
    ids = [conversation.id for conversation in rows
           if _conversation_peer_id(conversation, actor) in authorized_ids]
    counts = _unread_map(db, actor, ids)
    values = [count for count in counts.values() if count > 0]
    return {"total_unread": sum(values), "unread_conversations": len(values)}


def _pair(actor_id: int, peer_id: int) -> tuple[int, int]:
    return (min(actor_id, peer_id), max(actor_id, peer_id))


def _conversation_summary(db: Session, conversation: Conversation, actor: User, peer: User) -> dict:
    contacts = list_contacts(db, actor)
    context = next((contact["context"] for contact in contacts if contact["user_id"] == peer.id), None)
    latest = _latest_message_map(db, [conversation.id]).get(conversation.id)
    unread = _unread_map(db, actor, [conversation.id]).get(conversation.id, 0)
    attachment_count = db.scalar(select(func.count(MessageAttachment.id)).where(
        MessageAttachment.message_id == latest.id)) if latest else 0
    return {
        "id": conversation.id,
        "participant": _contact(peer, context),
        "last_message": ({"content": latest.content, "created_at": latest.created_at,
                          "sender_id": latest.sender_id, "attachment_count": attachment_count or 0}
                         if latest else None),
        "unread_count": unread,
    }


def create_or_open_conversation(db: Session, actor: User, recipient_user_id: int) -> dict:
    _check_active_actor(actor)
    if actor.id == recipient_user_id:
        raise AppError(422, "invalid_recipient", "Choose another user to start a conversation.")
    with conflict_guard(db):
        users = db.scalars(select(User).where(User.id.in_((actor.id, recipient_user_id)))
                           .order_by(User.id).with_for_update()).all()
        peer = next((user for user in users if user.id == recipient_user_id), None)
        if peer is None:
            raise AppError(404, "contact_not_found", "Contact not found.")
        if not _can_communicate(db, actor, peer):
            raise AppError(403, "recipient_not_allowed", "You cannot message this user.")
        low_id, high_id = _pair(actor.id, peer.id)
        conversation = db.scalar(select(Conversation).where(
            Conversation.participant_low_id == low_id,
            Conversation.participant_high_id == high_id,
        ))
        if conversation is None:
            limiter.check(f"message-conversation:{actor.id}", 50, 3600)
            conversation = Conversation(participant_low_id=low_id, participant_high_id=high_id,
                                        created_by_user_id=actor.id)
            db.add(conversation)
            db.flush()
            db.add_all([
                ConversationParticipant(conversation_id=conversation.id, user_id=actor.id),
                ConversationParticipant(conversation_id=conversation.id, user_id=peer.id),
            ])
            audit_service.record(db, "message.conversation_create", actor.id, "conversation", conversation.id,
                                 {"participant_ids": [low_id, high_id]})
            limiter.hit(f"message-conversation:{actor.id}", 3600)
            db.commit()
        else:
            db.commit()
    return _conversation_summary(db, conversation, actor, peer)


def list_messages(db: Session, actor: User, conversation_id: int, *, before_id: int | None = None,
                  limit: int = 50, q: str | None = None) -> dict:
    conversation, peer, own_participant = _conversation_for_user(db, conversation_id, actor)
    peer_participant = db.scalar(select(ConversationParticipant).where(
        ConversationParticipant.conversation_id == conversation.id,
        ConversationParticipant.user_id == peer.id,
    ))
    stmt = select(Message, User).join(User, User.id == Message.sender_id).where(
        Message.conversation_id == conversation.id,
    )
    if before_id:
        stmt = stmt.where(Message.id < before_id)
    if q and q.strip():
        escaped = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        stmt = stmt.where(Message.content.ilike(f"%{escaped}%", escape="\\"))
    rows = db.execute(stmt.order_by(Message.id.desc()).limit(limit + 1)).all()
    has_more = len(rows) > limit
    rows = list(reversed(rows[:limit]))
    message_ids = [message.id for message, _sender in rows]
    attachments_by_message: dict[int, list[MessageAttachment]] = defaultdict(list)
    if message_ids:
        for attachment in db.scalars(select(MessageAttachment).where(
                MessageAttachment.message_id.in_(message_ids)).order_by(MessageAttachment.id)).all():
            attachments_by_message[attachment.message_id].append(attachment)
    result = [_message_out(message, sender, attachments_by_message[message.id],
                           peer_participant.last_read_message_id if peer_participant else None)
              for message, sender in rows]
    if q and q.strip():
        return {"items": result, "has_more": False,
                "next_before_id": result[0]["id"] if result else None}
    return {"items": result, "has_more": has_more,
            "next_before_id": result[0]["id"] if has_more and result else None}


def mark_read(db: Session, actor: User, conversation_id: int, through_message_id: int | None) -> dict:
    conversation, _peer, participant = _conversation_for_user(db, conversation_id, actor)
    with conflict_guard(db):
        participant = db.scalar(select(ConversationParticipant).where(
            ConversationParticipant.conversation_id == conversation.id,
            ConversationParticipant.user_id == actor.id,
        ).with_for_update())
        read_through_id = participant.last_read_message_id
        if through_message_id is None:
            through_message_id = read_through_id
        elif db.scalar(select(Message.id).where(
                Message.id == through_message_id,
                Message.conversation_id == conversation.id,
        )) is None:
            raise AppError(404, "message_not_found", "Message not found in this conversation.")
        if through_message_id is not None and (participant.last_read_message_id is None
                                               or through_message_id > participant.last_read_message_id):
            participant.last_read_message_id = through_message_id
            participant.last_read_at = func.now()
            audit_service.record(db, "message.read", actor.id, "conversation", conversation.id, {})
            db.commit()
            read_through_id = through_message_id
        else:
            db.rollback()
    return {"read_through_id": read_through_id, "unread_count": 0}


def _storage_root() -> Path:
    configured = Path(get_settings().message_storage_path).expanduser()
    backend_root = Path(__file__).resolve().parents[2]
    root = configured if configured.is_absolute() else backend_root / configured
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    return root.resolve()


def _filename(value: str | None) -> str:
    name = (value or "attachment").replace("\\", "/").split("/")[-1]
    name = _SAFE_FILENAME.sub("_", name).strip(" .")[:180]
    return name or "attachment"


def _looks_like(extension: str, data: bytes) -> bool:
    if extension == ".pdf":
        return data.startswith(b"%PDF-")
    if extension in {".jpg", ".jpeg"}:
        return data.startswith(b"\xff\xd8\xff")
    if extension == ".png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if extension == ".webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if extension in {".xlsx", ".docx"}:
        if not data.startswith(b"PK\x03\x04"):
            return False
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                names = set(archive.namelist())
                expected = "xl/workbook.xml" if extension == ".xlsx" else "word/document.xml"
                return "[Content_Types].xml" in names and expected in names
        except (OSError, zipfile.BadZipFile):
            return False
    if extension in {".xls", ".doc"}:
        return data.startswith(bytes.fromhex("D0CF11E0A1B11AE1"))
    return False


def _validate_upload(filename: str, data: bytes) -> str:
    extension = Path(filename).suffix.lower()
    mime_type = _MIME_BY_EXTENSION.get(extension)
    if mime_type is None:
        raise AppError(422, "unsupported_attachment", "This file type is not allowed.")
    if not data or not _looks_like(extension, data):
        raise AppError(422, "invalid_attachment", "The file content does not match its file type.")
    return mime_type


def send_message(db: Session, actor: User, conversation_id: int, content: str,
                 client_nonce: str, uploads: list) -> dict:
    conversation, _peer, _participant = _conversation_for_user(db, conversation_id, actor)
    body = (content or "").strip()
    if len(body) > 4000:
        raise AppError(422, "message_too_long", "Messages can contain at most 4,000 characters.")
    if len(uploads) > 3:
        raise AppError(422, "too_many_attachments", "Attach up to 3 files to one message.")
    try:
        nonce = str(uuid.UUID(client_nonce))
    except (ValueError, TypeError, AttributeError):
        raise AppError(422, "invalid_message_id", "The message request ID is invalid.") from None
    if not body and not uploads:
        raise AppError(422, "empty_message", "Write a message or attach a file before sending.")

    existing = db.scalar(select(Message).where(Message.sender_id == actor.id, Message.client_nonce == nonce))
    if existing is not None:
        if existing.conversation_id != conversation.id:
            raise AppError(409, "message_request_conflict", "This message request was already used.")
        return _message_by_id(db, actor, conversation, existing.id)

    limiter.check(f"message-send:{actor.id}", 60, 60)

    root = _storage_root()
    saved_paths: list[Path] = []
    total_size = 0
    created_message: Message | None = None
    try:
        with conflict_guard(db):
            # Serializes writes per conversation; sequence IDs now follow delivery order for unread cursors.
            locked = db.scalar(select(Conversation).where(Conversation.id == conversation.id).with_for_update())
            if locked is None:
                raise AppError(404, "conversation_not_found", "Conversation not found.")
            # Assignment can change while a client is composing a message.
            peer = db.get(User, _conversation_peer_id(locked, actor))
            if peer is None or not _can_communicate(db, actor, peer):
                raise AppError(404, "conversation_not_found", "Conversation not found.")
            existing = db.scalar(select(Message).where(Message.sender_id == actor.id, Message.client_nonce == nonce))
            if existing is not None:
                if existing.conversation_id != locked.id:
                    raise AppError(409, "message_request_conflict", "This message request was already used.")
                db.rollback()
                return _message_by_id(db, actor, locked, existing.id)

            created_message = Message(conversation_id=locked.id, sender_id=actor.id, content=body,
                                      client_nonce=nonce)
            db.add(created_message)
            db.flush()
            for upload in uploads:
                name = _filename(upload.filename)
                remaining = get_settings().message_attachment_max_bytes - total_size
                if remaining <= 0:
                    raise AppError(413, "attachment_too_large", "The total attachment size is over the allowed limit.")
                data = upload.file.read(remaining + 1)
                if len(data) > remaining:
                    raise AppError(413, "attachment_too_large", "The total attachment size is over the allowed limit.")
                mime_type = _validate_upload(name, data)
                total_size += len(data)
                key = uuid.uuid4().hex + uuid.uuid4().hex
                stored_path = root / key
                with stored_path.open("xb") as output:
                    output.write(data)
                try:
                    stored_path.chmod(0o600)
                except OSError:
                    pass
                saved_paths.append(stored_path)
                db.add(MessageAttachment(message_id=created_message.id, original_filename=name,
                                         storage_key=key, mime_type=mime_type, size_bytes=len(data)))
            locked.last_message_at = created_message.created_at
            audit_service.record(db, "message.send", actor.id, "conversation", locked.id,
                                 {"attachment_count": len(uploads)})
            limiter.hit(f"message-send:{actor.id}", 60)
            db.commit()
    except Exception:
        db.rollback()
        for path in saved_paths:
            path.unlink(missing_ok=True)
        raise
    return _message_by_id(db, actor, conversation, created_message.id)


def _message_by_id(db: Session, actor: User, conversation: Conversation, message_id: int) -> dict:
    row = db.execute(select(Message, User).join(User, User.id == Message.sender_id).where(
        Message.id == message_id, Message.conversation_id == conversation.id)).first()
    if row is None:
        raise AppError(404, "message_not_found", "Message not found.")
    peer_id = _conversation_peer_id(conversation, actor)
    peer_participant = db.scalar(select(ConversationParticipant).where(
        ConversationParticipant.conversation_id == conversation.id,
        ConversationParticipant.user_id == peer_id,
    ))
    attachments = db.scalars(select(MessageAttachment).where(MessageAttachment.message_id == message_id)
                              .order_by(MessageAttachment.id)).all()
    return _message_out(row[0], row[1], attachments,
                        peer_participant.last_read_message_id if peer_participant else None)


def list_attachments(db: Session, actor: User, conversation_id: int, kind: str = "all") -> dict:
    conversation, _peer, _participant = _conversation_for_user(db, conversation_id, actor)
    stmt = (select(MessageAttachment).join(Message, Message.id == MessageAttachment.message_id)
            .where(Message.conversation_id == conversation.id))
    if kind == "media":
        stmt = stmt.where(MessageAttachment.mime_type.like("image/%"))
    elif kind == "files":
        stmt = stmt.where(~MessageAttachment.mime_type.like("image/%"))
    rows = db.scalars(stmt.order_by(MessageAttachment.created_at.desc(), MessageAttachment.id.desc()).limit(100)).all()
    return {"items": [_attachment_out(row, conversation.id) for row in rows], "total": len(rows)}


def attachment_for_download(db: Session, actor: User, conversation_id: int, attachment_id: int):
    conversation, _peer, _participant = _conversation_for_user(db, conversation_id, actor)
    result = db.execute(select(MessageAttachment, Message).join(
        Message, Message.id == MessageAttachment.message_id).where(
            MessageAttachment.id == attachment_id,
            Message.conversation_id == conversation.id,
        )).first()
    if result is None:
        raise AppError(404, "attachment_not_found", "Attachment not found.")
    attachment, _message = result
    path = _storage_root() / attachment.storage_key
    if not path.is_file():
        raise AppError(404, "attachment_not_found", "Attachment not found.")
    return attachment, path
