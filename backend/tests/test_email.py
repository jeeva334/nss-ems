"""Real-email (Resend) behaviour. All HTTP goes through httpx.MockTransport: the real httpx request/serialisation
code runs, but nothing ever leaves the machine and no real email is sent."""
import hashlib
import json
import logging
import re
import types
from pathlib import Path

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import select, text

from app.core.config import ConfigError, get_settings, load_settings
from app.models import AuditLog, Invitation, User
from app.services import email_service, invitation_service
from app.services.email_service import EmailDeliveryError, ResendSender
from tests.conftest import PASSWORD, new_user_payload

API = "/api/v1"
KEY = "re_TESTKEY_0123456789abcdefSECRET"
GOOD_FROM = "Manpower Portal <invites@mail.acme-staffing.com>"
SITE = "https://portal.acme-staffing.com"


def _clear_sender_cache():
    # A test may have replaced get_email_sender with a plain function; only the real one has cache_clear.
    getattr(email_service.get_email_sender, "cache_clear", lambda: None)()


@pytest.fixture(autouse=True)
def fresh_sender_cache():
    _clear_sender_cache()
    yield
    _clear_sender_cache()


def cfg_kwargs(**over):
    base = dict(_env_file=None, database_url="postgresql+psycopg://u:DBPW-LEAK@h/db",
                secret_key="SECRET-LEAK-" + "x" * 30, email_provider="resend", resend_api_key=KEY,
                employee_pii_encryption_key="a" * 64, email_from=GOOD_FROM, frontend_base_url=SITE)
    base.update(over)
    return base


def resend_cfg():
    return get_settings().model_copy(update={"email_provider": "resend", "resend_api_key": SecretStr(KEY),
                                             "email_from": GOOD_FROM, "frontend_base_url": SITE})


# =============================================================== configuration (startup validation)
@pytest.mark.parametrize("over,expected", [
    (dict(email_provider="resned"), "EMAIL_PROVIDER must be"),
    (dict(email_provider="smtp"), "EMAIL_PROVIDER must be"),
    (dict(resend_api_key=None), "RESEND_API_KEY is not set"),
    (dict(resend_api_key="   "), "RESEND_API_KEY is not set"),
    (dict(resend_api_key="replace_with_your_resend_api_key"), "placeholder value"),
    (dict(resend_api_key="re_abc def"), "must not contain spaces"),
    (dict(email_from="Manpower Portal <no-reply@example.com>"), "EMAIL_FROM is still a placeholder"),
    (dict(email_from="Manpower Portal <your-verified-sender@example.com>"), "EMAIL_FROM is still a placeholder"),
    (dict(email_from="not-an-email"), "EMAIL_FROM must look like"),
    (dict(email_from="A <a@b.co>\r\nBcc: attacker@evil.com"), "EMAIL_FROM must look like"),
    (dict(frontend_base_url="localhost:5173"), "FRONTEND_BASE_URL"),
    (dict(frontend_base_url="http://localhost:5173/#token"), "FRONTEND_BASE_URL"),
    (dict(app_env="production", email_provider="dev_outbox"), "Production requires EMAIL_PROVIDER=resend"),
    (dict(app_env="production", frontend_base_url="http://portal.acme-staffing.com"), "public https URL"),
    (dict(app_env="production", frontend_base_url="https://localhost"), "public https URL"),
])
def test_invalid_email_configuration_is_rejected_with_safe_message(over, expected):
    if over.get("app_env") == "production":
        over.setdefault("secret_key", "p" * 48)
    with pytest.raises(ConfigError) as e:
        load_settings(**cfg_kwargs(**over))
    msg = str(e.value)
    assert expected in msg
    for secret in ("DBPW-LEAK", "SECRET-LEAK", KEY, "re_abc def"):
        assert secret not in msg  # setting VALUES are never part of an error


def test_provider_value_is_normalised_but_never_falls_back():
    assert load_settings(**cfg_kwargs(email_provider="  Resend ")).email_provider == "resend"
    assert load_settings(**cfg_kwargs(email_provider="DEV_OUTBOX")).email_provider == "dev_outbox"


def test_valid_production_configuration_is_accepted_and_hides_secrets():
    s = load_settings(**cfg_kwargs(app_env="production", secret_key="p" * 48, frontend_base_url=SITE + "/"))
    assert s.frontend_base_url == SITE  # trailing slash removed so links are built consistently
    for text_ in (repr(s), str(s), json.dumps(email_service.describe_email_config(s))):
        assert KEY not in text_ and "p" * 48 not in text_
    assert email_service.describe_email_config(s) == {
        "provider": "resend", "sender_domain": "mail.acme-staffing.com", "frontend_host": "portal.acme-staffing.com"}


def test_legit_domain_starting_with_your_is_not_mistaken_for_a_placeholder():
    s = load_settings(**cfg_kwargs(email_from="Staffing <hr@your-staffing.com>"))
    assert s.email_from.endswith("<hr@your-staffing.com>")


def test_env_example_matches_the_validator(tmp_path, monkeypatch):
    example = Path(__file__).resolve().parent.parent / ".env.example"
    from dotenv import dotenv_values
    for k in dotenv_values(example):  # make sure only the FILE is read, not conftest's pinned env
        monkeypatch.delenv(k, raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    with pytest.raises(ConfigError) as e:  # copied unchanged: placeholders must be refused, nothing else
        load_settings(_env_file=str(example), email_provider="resend", resend_api_key="replace_with_your_resend_api_key")
    lines = str(e.value).splitlines()[1:]
    assert len(lines) == 2 and any("RESEND_API_KEY" in l for l in lines) and any("EMAIL_FROM" in l for l in lines)
    filled = tmp_path / ".env"
    filled.write_text(example.read_text().replace("EMAIL_PROVIDER=dev_outbox", "EMAIL_PROVIDER=resend\nRESEND_API_KEY=" + KEY)
                      .replace("no-reply@example.com", "invites@mail.acme-staffing.com"))
    s = load_settings(_env_file=str(filled))
    assert s.email_provider == "resend" and s.email_from == GOOD_FROM and s.frontend_base_url == "http://localhost:5173"
    assert s.login_max_failures == 5 and s.invitation_ttl_hours == 24


def test_example_file_contains_no_real_looking_secrets():
    text_ = (Path(__file__).resolve().parent.parent / ".env.example").read_text()
    assert not re.search(r"re_[A-Za-z0-9]{20,}", text_) and ":1234@" not in text_


# =============================================================== provider selection: no silent fallback
def test_provider_selects_the_matching_sender(monkeypatch):
    monkeypatch.setattr(email_service, "get_settings", resend_cfg)
    assert isinstance(email_service.get_email_sender(), ResendSender)
    _clear_sender_cache()
    monkeypatch.setattr(email_service, "get_settings", lambda: get_settings())  # conftest pins dev_outbox
    assert isinstance(email_service.get_email_sender(), email_service.DevOutboxSender)


def test_misconfigured_resend_raises_instead_of_using_dev_outbox(monkeypatch):
    bad = resend_cfg().model_copy(update={"resend_api_key": SecretStr("")})
    monkeypatch.setattr(email_service, "get_settings", lambda: bad)
    with pytest.raises(EmailDeliveryError) as e:
        email_service.get_email_sender()
    assert e.value.code == "email_not_configured"
    with pytest.raises(EmailDeliveryError):
        ResendSender(bad)


def test_dev_outbox_is_refused_in_production(monkeypatch):
    monkeypatch.setattr(email_service, "get_settings", lambda: get_settings().model_copy(update={"app_env": "production"}))
    with pytest.raises(EmailDeliveryError) as e:
        email_service.DevOutboxSender().send("a@b.co", "s", "<p>x</p>")
    assert e.value.code == "dev_outbox_disabled_in_production"


# =============================================================== Resend request construction & responses
def make_sender(handler):
    calls = []

    def dispatch(request):
        calls.append(request)
        return handler(request)
    return ResendSender(resend_cfg(), transport=httpx.MockTransport(dispatch)), calls


def test_request_matches_the_resend_api_contract():
    sender, calls = make_sender(lambda r: httpx.Response(200, json={"id": "msg_123"}))
    assert sender.send("new.user@example.org", "Subject line", "<p>hello</p>", text="hello") == "msg_123"
    (req,) = calls
    assert req.method == "POST" and str(req.url) == "https://api.resend.com/emails"
    assert req.headers["authorization"] == f"Bearer {KEY}"
    assert req.headers["content-type"] == "application/json"
    assert json.loads(req.content) == {"from": GOOD_FROM, "to": ["new.user@example.org"], "subject": "Subject line",
                                       "html": "<p>hello</p>", "text": "hello"}


def test_text_part_is_omitted_when_not_given():
    sender, calls = make_sender(lambda r: httpx.Response(200, json={"id": "m"}))
    sender.send("a@b.co", "s", "<p>x</p>")
    assert "text" not in json.loads(calls[0].content)


def test_timeouts_and_redirect_policy(monkeypatch):
    seen = {}
    real = httpx.Client

    def spy(*a, **kw):
        seen.update(kw)
        return real(*a, **kw)
    monkeypatch.setattr(email_service.httpx, "Client", spy)
    sender, _ = make_sender(lambda r: httpx.Response(200, json={"id": "m"}))
    sender.send("a@b.co", "s", "<p>x</p>")
    assert seen["timeout"].connect == 5 and seen["timeout"].read == 10 and seen["follow_redirects"] is False


def test_redirects_are_never_followed_so_the_api_key_cannot_be_forwarded():
    sender, calls = make_sender(lambda r: httpx.Response(302, headers={"location": "https://evil.example/steal"}))
    with pytest.raises(EmailDeliveryError) as e:
        sender.send("a@b.co", "s", "<p>x</p>")
    assert e.value.code == "provider_http_302" and len(calls) == 1


@pytest.mark.parametrize("response,code", [
    (httpx.Response(401, json={"name": "invalid_api_key", "message": f"API key {KEY} is invalid"}), "provider_http_401_invalid_api_key"),
    (httpx.Response(403, json={"name": "validation_error", "message": "domain not verified for a@b.co"}), "provider_http_403_validation_error"),
    (httpx.Response(422, json={"name": "invalid_from_address", "message": "bad"}), "provider_http_422_invalid_from_address"),
    (httpx.Response(429, json={"name": "rate_limit_exceeded", "message": "slow down"}), "provider_http_429_rate_limit_exceeded"),
    (httpx.Response(500, text="<html>Internal error</html>"), "provider_http_500"),
    (httpx.Response(503, json=["not", "a", "dict"]), "provider_http_503"),
    (httpx.Response(400, json={"name": "<script>alert(1)</script>", "message": "x"}), "provider_http_400"),
    (httpx.Response(400, json={"name": "x" * 500}), "provider_http_400"),
])
def test_provider_errors_become_safe_codes(response, code):
    sender, _ = make_sender(lambda r: response)
    with pytest.raises(EmailDeliveryError) as e:
        sender.send("a@b.co", "s", "<p>x</p>")
    assert e.value.code == code
    for leaked in (KEY, "a@b.co", "domain not verified", "API key"):
        assert leaked not in e.value.code  # provider message/body is never kept


@pytest.mark.parametrize("exc,code", [
    (httpx.ReadTimeout("slow"), "provider_timeout"), (httpx.ConnectTimeout("slow"), "provider_timeout"),
    (httpx.PoolTimeout("slow"), "provider_timeout"), (httpx.ConnectError("dns"), "provider_unreachable"),
    (httpx.RemoteProtocolError("bad"), "provider_unreachable"),
])
def test_network_failures_become_safe_codes(exc, code):
    def boom(request):
        raise exc
    sender, _ = make_sender(boom)
    with pytest.raises(EmailDeliveryError) as e:
        sender.send("a@b.co", "s", "<p>x</p>")
    assert e.value.code == code


@pytest.mark.parametrize("response", [httpx.Response(200, json={}), httpx.Response(200, text="OK"),
                                      httpx.Response(200, json={"id": ""}), httpx.Response(202, json=[1])])
def test_acceptance_is_only_claimed_when_the_provider_returns_a_message_id(response):
    sender, _ = make_sender(lambda r: response)
    with pytest.raises(EmailDeliveryError) as e:
        sender.send("a@b.co", "s", "<p>x</p>")
    assert e.value.code == "provider_unexpected_response"


def test_the_network_guard_really_blocks_unmocked_requests(no_real_network):
    with pytest.raises(httpx.ConnectError):
        httpx.get("https://api.resend.com/emails")
    assert no_real_network == ["api.resend.com"]  # the attempt was recorded...
    no_real_network.clear()                        # ...and is cleared here only because this test provoked it on purpose


# =============================================================== end-to-end through the API (mocked Resend)
@pytest.fixture
def resend(monkeypatch, admin_client):
    st = types.SimpleNamespace(calls=[], cfg=resend_cfg(), admin=admin_client)
    st.handler = lambda r: httpx.Response(200, json={"id": "re-msg-1"})

    def dispatch(request):
        st.calls.append(request)
        return st.handler(request)
    sender = ResendSender(st.cfg, transport=httpx.MockTransport(dispatch))
    monkeypatch.setattr(email_service, "get_email_sender", lambda: sender)
    monkeypatch.setattr(invitation_service, "get_settings", lambda: st.cfg)
    st.body = lambda i=-1: json.loads(st.calls[i].content)
    st.token = lambda i=-1: re.search(r"#token=([\w-]+)", st.body(i)["html"]).group(1)
    st.create = lambda **o: admin_client.post(f"{API}/users", json=new_user_payload(**o))
    return st


def test_create_user_sends_a_real_invitation_through_resend(resend, db):
    r = resend.create()
    assert r.status_code == 201
    assert r.json()["delivery"] == {"status": "sent", "provider": "resend", "error": None}
    assert r.json()["user"]["status"] == "PENDING"
    assert len(resend.calls) == 1
    body, token = resend.body(), resend.token()
    assert body["to"] == ["asha@example.com"] and body["from"] == GOOD_FROM
    assert "Asha Rao" in body["html"] and "expires in 24 hours" in body["html"]
    assert f"{SITE}/activate#token={token}" in body["html"] and f"{SITE}/activate#token={token}" in body["text"]
    assert "Asha Rao" in body["text"] and "24 hours" in body["text"]
    # only the hash is stored, and the raw token appears nowhere in the database
    inv = db.scalar(select(Invitation))
    assert inv.token_hash == hashlib.sha256(token.encode()).hexdigest() and inv.sent_at is not None
    dump = json.dumps([db.execute(text(f"SELECT row_to_json(t)::text FROM {t} t")).scalars().all()
                       for t in ("invitations", "users", "audit_logs", "sessions")], default=str)
    assert token not in dump and KEY not in dump
    sent = db.scalar(select(AuditLog).where(AuditLog.action == "invitation.sent"))
    assert sent.meta == {"provider": "resend", "message_id": "re-msg-1"}
    assert db.scalar(select(User).where(User.email == "asha@example.com")).password_hash is None


def test_html_in_the_name_is_escaped_in_the_email(resend):
    resend.create(full_name="Bob <script>alert(1)</script>", email="bob@example.com")
    html_ = resend.body()["html"]
    assert "<script>" not in html_ and "&lt;script&gt;" in html_


def test_recipient_can_activate_from_the_emailed_link(resend, client, db):
    resend.create()
    token = resend.token()
    r = client.post(f"{API}/auth/activate", json={"token": token, "password": "BrandNewPass123", "confirm_password": "BrandNewPass123"})
    assert r.status_code == 200
    user = db.scalar(select(User).where(User.email == "asha@example.com"))
    assert user.status == "ACTIVE" and user.password_hash.startswith("$argon2id$") and "BrandNewPass" not in user.password_hash
    assert db.scalar(select(Invitation)).consumed_at is not None
    again = client.post(f"{API}/auth/activate", json={"token": token, "password": "BrandNewPass123", "confirm_password": "BrandNewPass123"})
    assert again.status_code == 400 and again.json()["error"]["code"] == "invitation_invalid"
    assert client.post(f"{API}/auth/login", json={"identifier": "asha@example.com", "password": "BrandNewPass123"}).status_code == 200


def test_expired_and_superseded_and_revoked_links_are_rejected(resend, client, db):
    uid = resend.create().json()["user"]["id"]
    first = resend.token()
    resend.admin.post(f"{API}/users/{uid}/invitations")  # resend => older token revoked
    second = resend.token()
    act = lambda t: client.post(f"{API}/auth/activate", json={"token": t, "password": "BrandNewPass123", "confirm_password": "BrandNewPass123"})
    assert first != second and act(first).json()["error"]["code"] == "invitation_invalid"
    db.execute(text("UPDATE invitations SET expires_at = now() - interval '1 minute' WHERE revoked_at IS NULL"))
    db.commit()
    assert act(second).json()["error"]["code"] == "invitation_expired"
    resend.admin.post(f"{API}/users/{uid}/invitations")
    third = resend.token()
    assert resend.admin.post(f"{API}/users/{uid}/invitations/revoke").status_code == 204
    assert act(third).json()["error"]["code"] == "invitation_invalid"
    assert db.scalar(select(User).where(User.id == uid)).status == "PENDING"


@pytest.mark.parametrize("handler,code", [
    (lambda r: httpx.Response(403, json={"name": "validation_error", "message": "You can only send testing emails to your own address"}),
     "provider_http_403_validation_error"),
    (lambda r: httpx.Response(401, json={"name": "invalid_api_key", "message": f"bad key {KEY}"}), "provider_http_401_invalid_api_key"),
    (lambda r: httpx.Response(500, text="boom"), "provider_http_500"),
])
def test_provider_failure_keeps_the_account_and_allows_resend(resend, db, handler, code):
    resend.handler = handler
    r = resend.create()
    assert r.status_code == 201 and r.json()["delivery"]["status"] == "failed" and r.json()["delivery"]["error"] == code
    uid = r.json()["user"]["id"]
    assert r.json()["user"]["status"] == "PENDING" and r.json()["invitation"]["state"] == "SEND_FAILED"
    detail = resend.admin.get(f"{API}/users/{uid}").json()
    assert detail["user"]["employee_id"] == "EMP0002" and detail["invitation"]["send_error"] == code
    failed = db.scalar(select(AuditLog).where(AuditLog.action == "invitation.send_failed"))
    assert failed.meta == {"error": code, "provider": "resend"}
    assert db.scalar(select(Invitation)).sent_at is None
    # the same address cannot be created twice, but the existing account can be re-invited
    assert resend.create().status_code == 409
    resend.handler = lambda r: httpx.Response(200, json={"id": "m2"})
    r2 = resend.admin.post(f"{API}/users/{uid}/invitations")
    assert r2.status_code == 201 and r2.json()["delivery"] == {"status": "sent", "provider": "resend", "error": None}
    live = db.scalars(select(Invitation).where(Invitation.revoked_at.is_(None))).all()
    assert len(live) == 1 and live[0].sent_at is not None


@pytest.mark.parametrize("exc,code", [(httpx.ReadTimeout("t"), "provider_timeout"), (httpx.ConnectError("c"), "provider_unreachable")])
def test_network_problems_during_user_creation(resend, exc, code):
    def boom(request):
        raise exc
    resend.handler = boom
    r = resend.create()
    assert r.status_code == 201 and r.json()["delivery"]["error"] == code and r.json()["user"]["status"] == "PENDING"


def test_misconfigured_resend_at_send_time_fails_visibly_without_using_the_dev_outbox(admin_client, monkeypatch):
    bad = resend_cfg().model_copy(update={"resend_api_key": SecretStr("replace_with_your_resend_api_key")})
    monkeypatch.setattr(email_service, "get_settings", lambda: bad)
    monkeypatch.setattr(invitation_service, "get_settings", lambda: bad)
    outbox = Path(email_service.__file__).resolve().parents[2] / ".dev_outbox" / "asha_at_example.com.html"
    outbox.unlink(missing_ok=True)
    r = admin_client.post(f"{API}/users", json=new_user_payload())
    assert r.status_code == 201 and r.json()["delivery"] == {"status": "failed", "provider": "resend", "error": "email_not_configured"}
    assert r.json()["user"]["status"] == "PENDING" and not outbox.exists()


def test_unexpected_sender_bug_does_not_lose_the_account_or_leak_details(admin_client, monkeypatch, caplog):
    class Broken:
        provider = "resend"

        def send(self, *a, **k):
            raise RuntimeError("internal detail with " + KEY)
    monkeypatch.setattr(email_service, "get_email_sender", lambda: Broken())
    caplog.set_level(logging.DEBUG)
    r = admin_client.post(f"{API}/users", json=new_user_payload())
    assert r.status_code == 201 and r.json()["delivery"]["error"] == "email_unexpected_error"
    assert "internal detail" not in r.text and KEY not in r.text and KEY not in caplog.text and "internal detail" not in caplog.text


def test_secrets_never_appear_in_responses_audit_or_logs(resend, caplog, db):
    caplog.set_level(logging.DEBUG)
    resend.handler = lambda r: httpx.Response(403, json={"name": "validation_error", "message": f"{KEY} not allowed for asha@example.com"})
    r1 = resend.create()
    resend.handler = lambda r: httpx.Response(200, json={"id": "m3"})
    uid = r1.json()["user"]["id"]
    r2 = resend.admin.post(f"{API}/users/{uid}/invitations")
    token = resend.token()
    surfaces = [r1.text, r2.text, resend.admin.get(f"{API}/users/{uid}").text, resend.admin.get(f"{API}/users").text,
                resend.admin.get(f"{API}/audit-logs", params={"page_size": 100}).text, caplog.text]
    for surface in surfaces:
        assert KEY not in surface and "re_TESTKEY" not in surface
        assert token not in surface and "activate#token" not in surface
        assert "not allowed for asha" not in surface  # provider message body is never surfaced
    assert "Bearer" not in caplog.text


def test_resend_rate_limit_for_invitations_still_applies(resend):
    uid = resend.create().json()["user"]["id"]
    codes = [resend.admin.post(f"{API}/users/{uid}/invitations").status_code for _ in range(5)]
    assert codes[:4] == [201] * 4 and codes[4] == 429


def test_failures_leave_a_safe_operator_log_line(resend, caplog):
    caplog.set_level(logging.INFO)
    resend.handler = lambda r: httpx.Response(403, json={"name": "validation_error", "message": "secret provider text for asha@example.com"})
    resend.create()
    line = next(r.getMessage() for r in caplog.records if r.name == "invitations")
    assert line == "invitation email failed provider=resend code=provider_http_403_validation_error"
    assert "asha@example.com" not in caplog.text and "secret provider text" not in caplog.text and KEY not in caplog.text
