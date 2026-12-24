
import re
from email.utils import parseaddr
from functools import lru_cache
from urllib.parse import urlparse

from pydantic import Field, SecretStr, ValidationError, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


EMAIL_PROVIDERS = ("dev_outbox", "resend", "gmail")

_KEY_PLACEHOLDER = re.compile(
    r"(replace[\_-]?with|your[\_-]|<|>|xxxx|changeme|change-me)", re.I
)
_ADDR_PLACEHOLDER = re.compile(
    r"(replace[\_-]?with|your[\_-]?(verified|sender|domain|address|email)|xxxx|changeme)",
    re.I,
)
_RESERVED_SENDER_DOMAINS = {
    "example.com",
    "example.org",
    "example.net",
    "localhost",
}
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "0.0.0.0"}


class ConfigError(Exception):
    """Invalid configuration. Messages must never contain secret values."""


def email_config_problems(s: "Settings") -> list[str]:
    """Return safe, value-free email configuration errors."""
    problems: list[str] = []

    if s.email_provider == "resend":
        key = (
            s.resend_api_key.get_secret_value().strip()
            if s.resend_api_key
            else ""
        )

        if not key:
            problems.append(
                "RESEND_API_KEY is not set (required when EMAIL_PROVIDER=resend)."
            )
        elif _KEY_PLACEHOLDER.search(key):
            problems.append(
                "RESEND_API_KEY is still a placeholder value; enter your real Resend API key."
            )
        elif re.search(r"\s", key):
            problems.append(
                "RESEND_API_KEY must not contain spaces or line breaks."
            )

        sender = s.email_from or ""
        _, addr = parseaddr(sender)
        domain = addr.rsplit("@", 1)[-1].lower() if "@" in addr else ""

        if (
            any(c in sender for c in "\r\n")
            or not re.fullmatch(r"[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+", addr)
        ):
            problems.append(
                "EMAIL_FROM must look like: Name <address@your-verified-domain.com>."
            )
        elif (
            domain in _RESERVED_SENDER_DOMAINS
            or _ADDR_PLACEHOLDER.search(addr)
        ):
            problems.append(
                "EMAIL_FROM is still a placeholder; use an address on a domain verified in Resend."
            )

    elif s.email_provider == "gmail":
        if not s.email_host.strip():
            problems.append("EMAIL_HOST must not be empty.")

        if not 1 <= s.email_port <= 65535:
            problems.append("EMAIL_PORT must be between 1 and 65535.")

        username = (s.email_username or "").strip()
        password = (
            s.email_password.get_secret_value().strip()
            if s.email_password
            else ""
        )

        if not username:
            problems.append(
                "EMAIL_USERNAME is required when EMAIL_PROVIDER=gmail."
            )
        elif not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", username):
            problems.append("EMAIL_USERNAME must be a valid email address.")

        if not password:
            problems.append(
                "EMAIL_PASSWORD is required when EMAIL_PROVIDER=gmail."
            )

        sender = s.email_from or ""
        _, addr = parseaddr(sender)

        if (
            any(c in sender for c in "\r\n")
            or not re.fullmatch(r"[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+", addr)
        ):
            problems.append(
                "EMAIL_FROM must contain a valid sender email address."
            )
        elif username and addr.lower() != username.lower():
            problems.append(
                "EMAIL_FROM must match EMAIL_USERNAME for Gmail SMTP."
            )

    # Invitation links are validated for every provider.
    u = urlparse(s.frontend_base_url or "")

    if u.scheme not in ("http", "https") or not u.netloc or u.query or u.fragment:
        problems.append(
            "FRONTEND_BASE_URL must be an http(s) URL such as "
            "http://localhost:5173 (no query or fragment)."
        )
    elif s.app_env == "production" and (
        u.scheme != "https" or (u.hostname or "") in _LOCAL_HOSTS
    ):
        problems.append(
            "FRONTEND_BASE_URL must be a public https URL in production."
        )

    return problems


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore",
        env_file_encoding="utf-8",
    )

    app_env: str = "development"
    database_url: SecretStr
    test_database_url: SecretStr | None = None
    secret_key: SecretStr
    employee_pii_encryption_key: SecretStr | None = None

    cors_origins: str = "http://localhost:5173"
    db_pool_size: int = 5
    db_max_overflow: int = 5
    log_level: str = "INFO"

    session_absolute_hours: int = 12
    session_idle_minutes: int = 60
    cookie_secure: bool | None = None
    cookie_samesite: str = "lax"

    login_max_failures: int = 5
    login_window_seconds: int = 900

    # Supported providers: dev_outbox, resend, gmail
    email_provider: str = "dev_outbox"

    # Resend settings
    resend_api_key: SecretStr | None = None

    # Gmail SMTP settings
    email_host: str = "smtp.gmail.com"
    email_port: int = 587
    email_username: str | None = None
    email_password: SecretStr | None = None

    email_from: str = "Manpower Portal <no-reply@example.com>"
    frontend_base_url: str = "http://localhost:5173"
    invitation_ttl_hours: int = 24

    message_storage_path: str = "private/message-attachments"
    message_attachment_max_bytes: int = Field(default=10 * 1024 * 1024, ge=1024, le=50 * 1024 * 1024)

    @field_validator("app_env")
    @classmethod
    def _env(cls, v: str) -> str:
        v = v.strip().lower()
        if v not in {"development", "test", "production"}:
            raise ValueError("APP_ENV must be development, test or production")
        return v

    @field_validator("email_provider", mode="before")
    @classmethod
    def _provider(cls, v):
        v = str(v).strip().lower()
        if v not in EMAIL_PROVIDERS:
            raise ValueError(
                "EMAIL_PROVIDER must be 'resend', 'dev_outbox', or 'gmail'"
            )
        return v

    @field_validator("frontend_base_url", mode="after")
    @classmethod
    def _strip_url(cls, v: str) -> str:
        return v.strip().rstrip("/")

    @field_validator("employee_pii_encryption_key", mode="before")
    @classmethod
    def _pii_key(cls, value):
        if value is None or (isinstance(value, str) and not value.strip()):
            return None
        raw = value.get_secret_value() if isinstance(value, SecretStr) else str(value).strip()
        if not re.fullmatch(r"[0-9a-fA-F]{64}", raw):
            raise ValueError("EMPLOYEE_PII_ENCRYPTION_KEY must be a 64-character hexadecimal key.")
        return SecretStr(raw)

    @model_validator(mode="after")
    def _guards(self):
        key = self.secret_key.get_secret_value()

        if self.app_env == "production" and (
            len(key) < 32 or key.startswith("change-me")
        ):
            raise ValueError("A strong SECRET_KEY is required in production")

        # Keep production restricted to the existing transactional provider.
        if self.app_env == "production" and self.email_provider not in {"resend","gmail"}:
            raise ValueError("Production requires EMAIL_PROVIDER=resend")

        if self.app_env == "production" and self.employee_pii_encryption_key is None:
            raise ValueError("EMPLOYEE_PII_ENCRYPTION_KEY is required in production.")

        problems = email_config_problems(self)
        if problems:
            raise ValueError("\n".join(problems))

        return self

    @property
    def secure_cookies(self) -> bool:
        return (
            self.cookie_secure
            if self.cookie_secure is not None
            else self.app_env == "production"
        )

    @property
    def cors_origin_list(self) -> list[str]:
        return [
            origin.strip()
            for origin in self.cors_origins.split(",")
            if origin.strip()
        ]


def safe_validation_messages(exc: ValidationError) -> list[str]:
    """Return validation messages without exposing submitted secret values."""
    out = []

    for err in exc.errors():
        loc = ".".join(str(p) for p in err.get("loc", ())).upper()
        msg = err.get("msg", "invalid value").removeprefix("Value error, ")
        lines = msg.split("\n")

        out.append(
            f"{loc}: {lines[0]}"
            if loc and not lines[0].startswith(loc)
            else lines[0]
        )
        out.extend(lines[1:])

    return out


def load_settings(**overrides) -> Settings:
    try:
        return Settings(**overrides)
    except ValidationError as exc:
        details = "\n".join(
            f" - {message}" for message in safe_validation_messages(exc)
        )
        raise ConfigError(
            f"Invalid configuration. Fix backend/.env "
            f"(see .env.example):\n{details}"
        ) from None


@lru_cache
def get_settings() -> Settings:
    return load_settings()
