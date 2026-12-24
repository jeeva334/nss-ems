from uuid import uuid4

from sqlalchemy import func, select

from app.models import (AuditLog, Client, Conversation, Message,
                        MessageAttachment, SupervisorAssignment, User)
from app.services import message_service
from app.services.message_service import list_contacts


def _login(user):
    from fastapi.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    response = client.post("/api/v1/auth/login", json={
        "identifier": user.email, "password": "CorrectHorse42Battery",
    })
    assert response.status_code == 200
    client.headers["X-CSRF-Token"] = response.json()["csrf_token"]
    return client


def _mapping(db, manager, supervisor, client=None):
    if client is not None:
        client.manager_id = manager.id
        db.add(client)
        db.commit()
    mapping = SupervisorAssignment(supervisor_id=supervisor.id, manager_id=manager.id,
                                  client_id=client.id if client else None)
    db.add(mapping)
    db.commit()
    return mapping


def _conversation(client, recipient_id):
    response = client.post("/api/v1/messages/conversations", json={"recipient_user_id": recipient_id})
    return response


def _send(client, conversation_id, content, nonce=None, files=None):
    data = {"content": content, "client_nonce": str(nonce or uuid4())}
    if files:
        return client.post(f"/api/v1/messages/conversations/{conversation_id}/messages",
                           data=data, files=[("files", file) for file in files])
    return client.post(f"/api/v1/messages/conversations/{conversation_id}/messages", data=data)


def test_contacts_are_role_scoped_to_active_admin_and_current_assignments(db, make_user):
    admin = make_user("ADMIN")
    second_admin = make_user("ADMIN")
    manager = make_user("MANAGER")
    mapped = make_user("SUPERVISOR")
    unrelated = make_user("SUPERVISOR")
    inactive_admin = make_user("ADMIN", status="INACTIVE")
    _mapping(db, manager, mapped)

    assert {contact["user_id"] for contact in list_contacts(db, admin)} == {manager.id, mapped.id, unrelated.id}
    assert {contact["user_id"] for contact in list_contacts(db, manager)} == {admin.id, second_admin.id, mapped.id}
    assert {contact["user_id"] for contact in list_contacts(db, mapped)} == {admin.id, second_admin.id, manager.id}
    assert inactive_admin.id not in {contact["user_id"] for contact in list_contacts(db, manager)}


def test_manager_can_open_admin_and_mapped_supervisor_but_not_unrelated_users(db, make_user):
    admin = make_user("ADMIN")
    manager = make_user("MANAGER")
    mapped = make_user("SUPERVISOR")
    unrelated_manager = make_user("MANAGER")
    unrelated_supervisor = make_user("SUPERVISOR")
    _mapping(db, manager, mapped)
    client = _login(manager)

    admin_chat = _conversation(client, admin.id)
    supervisor_chat = _conversation(client, mapped.id)
    assert admin_chat.status_code == supervisor_chat.status_code == 200
    assert _conversation(client, unrelated_manager.id).status_code == 403
    assert _conversation(client, unrelated_supervisor.id).status_code == 403


def test_admin_can_start_direct_chat_with_any_manager_or_supervisor(admin_client, make_user):
    manager = make_user("MANAGER")
    supervisor = make_user("SUPERVISOR")

    assert _conversation(admin_client, manager.id).status_code == 200
    assert _conversation(admin_client, supervisor.id).status_code == 200


def test_supervisor_can_chat_with_mapped_manager_and_admin_only(db, make_user):
    admin = make_user("ADMIN")
    manager = make_user("MANAGER")
    supervisor = make_user("SUPERVISOR")
    other_manager = make_user("MANAGER")
    other_supervisor = make_user("SUPERVISOR")
    _mapping(db, manager, supervisor)
    client = _login(supervisor)

    assert _conversation(client, admin.id).status_code == 200
    assert _conversation(client, manager.id).status_code == 200
    assert _conversation(client, other_manager.id).status_code == 403
    assert _conversation(client, other_supervisor.id).status_code == 403


def test_direct_conversation_is_opened_once_and_unrelated_ids_are_hidden(db, make_user):
    admin = make_user("ADMIN")
    manager = make_user("MANAGER")
    supervisor = make_user("SUPERVISOR")
    first = _conversation(_login(admin), manager.id)
    second = _conversation(_login(manager), admin.id)

    assert first.status_code == second.status_code == 200
    assert first.json()["id"] == second.json()["id"]
    assert db.scalar(select(func.count(Conversation.id))) == 1
    outsider = _login(supervisor)
    assert outsider.get(f"/api/v1/messages/conversations/{first.json()['id']}/messages").status_code == 404
    assert outsider.post(f"/api/v1/messages/conversations/{first.json()['id']}/read").status_code == 404


def test_messages_send_idempotently_and_paginate_old_history(db, make_user):
    admin = make_user("ADMIN")
    manager = make_user("MANAGER")
    manager_client = _login(manager)
    admin_client = _login(admin)
    conversation = _conversation(manager_client, admin.id).json()
    nonce = uuid4()
    first = _send(manager_client, conversation["id"], "First message", nonce)
    retry = _send(manager_client, conversation["id"], "First message", nonce)
    _send(admin_client, conversation["id"], "Second message")
    _send(manager_client, conversation["id"], "Third message")
    _send(admin_client, conversation["id"], "Fourth message")

    assert first.status_code == retry.status_code == 201
    assert first.json()["id"] == retry.json()["id"]
    assert db.scalar(select(func.count(Message.id))) == 4
    latest = manager_client.get(f"/api/v1/messages/conversations/{conversation['id']}/messages", params={"limit": 2})
    assert [message["content"] for message in latest.json()["items"]] == ["Third message", "Fourth message"]
    older = manager_client.get(f"/api/v1/messages/conversations/{conversation['id']}/messages",
                               params={"limit": 2, "before_id": latest.json()["next_before_id"]})
    assert [message["content"] for message in older.json()["items"]] == ["First message", "Second message"]


def test_unread_counts_exclude_own_messages_and_clear_after_mark_read(db, make_user):
    admin = make_user("ADMIN")
    manager = make_user("MANAGER")
    manager_client = _login(manager)
    admin_client = _login(admin)
    conversation = _conversation(manager_client, admin.id).json()
    _send(manager_client, conversation["id"], "Outbound")
    assert manager_client.get("/api/v1/messages/unread-count").json()["total_unread"] == 0
    _send(admin_client, conversation["id"], "Incoming")
    assert manager_client.get("/api/v1/messages/unread-count").json() == {
        "total_unread": 1, "unread_conversations": 1,
    }
    read = manager_client.post(f"/api/v1/messages/conversations/{conversation['id']}/read",
                               json={"through_message_id": admin_client.get(
                                   f"/api/v1/messages/conversations/{conversation['id']}/messages"
                               ).json()["items"][-1]["id"]})
    assert read.status_code == 200 and read.json()["unread_count"] == 0
    assert manager_client.get("/api/v1/messages/unread-count").json()["total_unread"] == 0
    admin_view = admin_client.get(f"/api/v1/messages/conversations/{conversation['id']}/messages").json()
    assert admin_view["items"][-1]["is_read"] is True


def test_revoked_assignment_removes_existing_manager_supervisor_conversation(db, make_user):
    manager = make_user("MANAGER")
    supervisor = make_user("SUPERVISOR")
    mapping = _mapping(db, manager, supervisor)
    manager_client = _login(manager)
    conversation = _conversation(manager_client, supervisor.id).json()
    db.delete(mapping)
    db.commit()

    response = manager_client.get(f"/api/v1/messages/conversations/{conversation['id']}/messages")
    assert response.status_code == 404


def test_private_attachment_upload_download_and_membership_checks(monkeypatch, tmp_path, db, make_user):
    monkeypatch.setattr(message_service.get_settings(), "message_storage_path", str(tmp_path))
    admin = make_user("ADMIN")
    manager = make_user("MANAGER")
    outsider = make_user("SUPERVISOR")
    manager_client = _login(manager)
    admin_client = _login(admin)
    conversation = _conversation(manager_client, admin.id).json()
    sent = _send(manager_client, conversation["id"], "", files=[("brief.pdf", b"%PDF-1.7\nprivate content", "application/pdf")])

    assert sent.status_code == 201
    attachment = sent.json()["attachments"][0]
    assert "storage_key" not in attachment
    downloaded = admin_client.get("/api/v1" + attachment["download_url"])
    assert downloaded.status_code == 200 and downloaded.content.startswith(b"%PDF-")
    assert downloaded.headers["content-disposition"].startswith("attachment;")
    assert _login(outsider).get("/api/v1" + attachment["download_url"]).status_code == 404
    assert db.scalar(select(func.count(MessageAttachment.id))) == 1


def test_unsupported_and_mismatched_attachments_are_rejected(monkeypatch, tmp_path, db, make_user):
    monkeypatch.setattr(message_service.get_settings(), "message_storage_path", str(tmp_path))
    admin = make_user("ADMIN")
    manager = make_user("MANAGER")
    client = _login(manager)
    conversation = _conversation(client, admin.id).json()

    unsupported = _send(client, conversation["id"], "", files=[("payload.exe", b"MZ data", "application/octet-stream")])
    mismatched = _send(client, conversation["id"], "", files=[("fake.pdf", b"not a PDF", "application/pdf")])
    assert unsupported.status_code == 422
    assert mismatched.status_code == 422
    assert db.scalar(select(func.count(MessageAttachment.id))) == 0


def test_attachment_size_limit_is_enforced_before_storage(monkeypatch, tmp_path, db, make_user):
    settings = message_service.get_settings()
    monkeypatch.setattr(settings, "message_storage_path", str(tmp_path))
    monkeypatch.setattr(settings, "message_attachment_max_bytes", 1024)
    admin = make_user("ADMIN")
    manager = make_user("MANAGER")
    client = _login(manager)
    conversation = _conversation(client, admin.id).json()
    too_large = _send(client, conversation["id"], "", files=[
        ("large.pdf", b"%PDF-1.7" + b"x" * 2048, "application/pdf"),
    ])

    assert too_large.status_code == 413
    assert db.scalar(select(func.count(Message.id))) == 0
    assert list(tmp_path.iterdir()) == []


def test_audit_events_never_store_message_content(db, make_user):
    admin = make_user("ADMIN")
    manager = make_user("MANAGER")
    client = _login(manager)
    conversation = _conversation(client, admin.id).json()
    secret_text = "confidential payroll content"
    _send(client, conversation["id"], secret_text)

    events = db.scalars(select(AuditLog).where(AuditLog.target_type == "conversation")).all()
    assert {event.action for event in events} >= {"message.conversation_create", "message.send"}
    assert all(secret_text not in str(event.meta) for event in events)
