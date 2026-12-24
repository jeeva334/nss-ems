import os
from pathlib import Path

from dotenv import dotenv_values

# TEST_DATABASE_URL may live in backend/.env (that file is not loaded into os.environ by pydantic-settings).
_dotenv = dotenv_values(Path(__file__).resolve().parent.parent / ".env")
os.environ["APP_ENV"] = "test"
os.environ["DATABASE_URL"] = (os.environ.get("TEST_DATABASE_URL") or _dotenv.get("TEST_DATABASE_URL")
                              or "postgresql+psycopg://manpower:devpassword@localhost:5432/manpower_test")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-pytest-only-0123456789")
# Pin everything a developer's real .env could change. Environment variables outrank .env, so tests are deterministic
# and can NEVER pick up a real Resend key or send a real email.
os.environ.update({"EMAIL_PROVIDER": "dev_outbox", "RESEND_API_KEY": "", "FRONTEND_BASE_URL": "http://localhost:5173",
                   "EMPLOYEE_PII_ENCRYPTION_KEY": "",
                   "INVITATION_TTL_HOURS": "24", "LOGIN_MAX_FAILURES": "5", "LOGIN_WINDOW_SECONDS": "900",
                   "EMAIL_FROM": "Manpower Portal <no-reply@example.com>"})

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.rate_limit import limiter
from app.core.security import hash_password
from app.db.session import SessionLocal, engine
from app.main import app
from app.models import User

PASSWORD = "CorrectHorse42Battery"
TABLES = "message_attachments, messages, message_conversation_participants, message_conversations, attendance_records, employees, assignment_history, supervisor_assignments, invitations, sessions, audit_logs, zone_wage_rates, clients, users"


@pytest.fixture(scope="session", autouse=True)
def migrated():
    cfg = Config(str(Path(__file__).resolve().parent.parent / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(__file__).resolve().parent.parent / "migrations"))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")  # tests exercise the real migration


@pytest.fixture(autouse=True)
def clean():
    limiter.reset()
    with engine.begin() as c:
        c.execute(text(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE"))
        c.execute(text("ALTER SEQUENCE employee_id_seq RESTART WITH 1"))  # test isolation only
        c.execute(text("ALTER SEQUENCE employee_code_seq RESTART WITH 1"))  # test isolation only


@pytest.fixture
def db():
    with SessionLocal() as s:
        yield s


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def make_user(db):
    n = {"i": 0}

    def _make(role="ADMIN", status="ACTIVE", password=PASSWORD, email=None):
        n["i"] += 1
        u = User(full_name=f"User {n['i']}", email=email or f"user{n['i']}@example.com",
                 mobile_number="9876543210", role=role, status=status,
                 password_hash=hash_password(password) if password else None)
        db.add(u)
        db.commit()
        return u
    return _make


class FakeSender:
    provider = "fake"

    def __init__(self):
        self.sent, self.fail_with = [], None

    def send(self, to, subject, body_html, text=None):
        from app.services.email_service import EmailDeliveryError
        if self.fail_with:
            raise EmailDeliveryError(self.fail_with)
        self.sent.append((to, body_html))
        return "fake-message-id"

    def last_token(self):
        import re
        return re.search(r"#token=([\w\-]+)", self.sent[-1][1]).group(1)


@pytest.fixture
def sender(monkeypatch):
    fake = FakeSender()
    monkeypatch.setattr("app.services.email_service.get_email_sender", lambda: fake)
    return fake


@pytest.fixture
def admin_client(client, make_user):
    """Logged-in Admin TestClient that sends the CSRF header automatically."""
    admin = make_user("ADMIN")
    r = client.post("/api/v1/auth/login", json={"identifier": admin.email, "password": PASSWORD})
    client.headers["X-CSRF-Token"] = r.json()["csrf_token"]
    client.admin = admin
    return client


def new_user_payload(**over):
    p = {"full_name": "Asha Rao", "mobile_number": "+91 98765-43210", "email": "Asha@Example.com", "role": "SUPERVISOR"}
    p.update(over)
    return p


@pytest.fixture(autouse=True)
def no_real_network(monkeypatch):
    """Automated tests must never reach the real network (and so can never send a real email).
    httpx.MockTransport (used by the Resend tests) is unaffected; any real transport use fails the test loudly."""
    import httpx
    attempts = []

    def blocked(self, request):
        attempts.append(str(request.url.host))
        raise httpx.ConnectError("real network access is blocked in tests")
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", blocked)
    yield attempts  # tests that probe the guard clear this list themselves
    assert not attempts, f"test attempted real network access to: {attempts}"
