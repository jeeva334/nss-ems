# Messages

The Messages page provides direct one-to-one conversations for active Admin, Manager, and Supervisor accounts. Group conversations are not enabled.

## Permissions

| Signed-in role | Permitted contacts |
| --- | --- |
| Admin | Any active Manager or Supervisor |
| Manager | Any active Admin and Supervisors currently mapped to that Manager |
| Supervisor | Any active Admin and the Manager in the current mapping |

The server derives the sender from the authenticated session, filters contact results, checks conversation membership on every conversation/message/file request, and rechecks current mapping permission before sending. An unassigned or remapped Manager/Supervisor pair cannot read the old conversation. Unauthorized conversation and attachment IDs return 404.

## Behavior

- Direct conversations are unique per participant pair; no group conversation controls are shown.
- Message history is paginated in batches of 50 and supports searching within a permitted conversation.
- Unread counts use the other participant's message IDs and the per-participant read cursor. The Messages navigation badge and conversation list use server counts.
- The page refreshes conversation summaries and the active conversation every five seconds, and syncs again when the browser tab becomes visible. This is REST polling, not WebSocket delivery.
- Messages are plain text with a 4,000-character limit. Client request UUIDs make retried sends idempotent.
- Up to three attachments and 10 MiB total per message are accepted: PDF, XLSX, DOCX, legacy XLS/DOC, JPG/JPEG, PNG, and WebP. Extensions and file signatures are checked, filenames are reduced to safe display names, and file bytes are stored outside PostgreSQL.
- Downloads pass through an authenticated route that verifies the caller's current conversation membership. No public file URL or object key is returned.
- The shared PostgreSQL failure limiter also caps new conversations at 50 per user per hour and successful message sends at 60 per user per minute.

## Configuration

- `MESSAGE_STORAGE_PATH` defaults to `private/message-attachments` below the backend directory. Keep this directory private, persistent, and excluded from web-server static roots. In multi-instance deployments, configure a shared private volume or replace the local adapter with private object storage.
- `MESSAGE_ATTACHMENT_MAX_BYTES` defaults to `10485760` (10 MiB), can be configured from 1 KiB to 50 MiB, and applies to the total files on one message.
- The example environment file uses `EMAIL_PROVIDER=dev_outbox` and contains no mail credentials. Configure real email settings in the ignored `backend/.env` file or deployment environment.

## API

- `GET /api/v1/messages/contacts?q=...`
- `GET /api/v1/messages/conversations`
- `POST /api/v1/messages/conversations` with `{"recipient_user_id": 42}`; opens the existing pair or creates it.
- `GET /api/v1/messages/unread-count`
- `GET /api/v1/messages/conversations/{id}/messages?limit=50&before_id=...`; optional `q` searches authorized history.
- `POST /api/v1/messages/conversations/{id}/messages` as multipart form fields `content`, `client_nonce`, and zero or more `files`.
- `POST /api/v1/messages/conversations/{id}/read` with `{"through_message_id": 123}` for the newest message the client has loaded; the read cursor will not jump over messages the client has not fetched.
- `GET /api/v1/messages/conversations/{id}/attachments?kind=all|files|media`
- `GET /api/v1/messages/conversations/{id}/attachments/{attachment_id}/download`

All writes use the portal's session cookie and CSRF token. Message bodies and file contents are not copied into audit metadata.

## Migration and local run

The additive Alembic migration is `6e1c8d4a2b70_messages_module.py`, following the existing attendance migration. Apply pending migrations from the backend directory with:

```powershell
alembic upgrade head
```

Start the API and UI using the repository's existing backend and frontend development commands. Install updated backend dependencies before startup so FastAPI can parse multipart uploads.

## Limitations

- Delivery uses five-second polling; it does not provide WebSocket push, online presence, typing indicators, or live delivery receipts.
- Attachments are stored on the application filesystem. Production should use a private persistent/shared volume or a private object-storage adapter and add malware scanning according to deployment policy.
- There are no group chats, editing/deleting messages, voice/video calls, or notification emails.
