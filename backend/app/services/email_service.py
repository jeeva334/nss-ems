
import html
import logging
import re
import smtplib
import ssl

from email.message import EmailMessage
from email.utils import make_msgid, parseaddr
from functools import lru_cache
from pathlib import Path
from string import Template
from urllib.parse import urlparse

import httpx

from app.core.config import Settings, email_config_problems, get_settings

log = logging.getLogger("email")
_TEMPLATES = Path(__file__).resolve().parent.parent / "templates"
RESEND_URL = "https://api.resend.com/emails"
INVITATION_SUBJECT = "Activate your Manpower Portal account"
_ERROR_NAME = re.compile(r"[a-z_]{3,40}")


class EmailDeliveryError(Exception):
    """Sanitized email delivery error."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def render_invitation(name: str, link: str, hours: int) -> str:
    return Template(
        (_TEMPLATES / "invitation_email.html").read_text(encoding="utf-8")
    ).substitute(
        name=html.escape(name),
        link=html.escape(link, quote=True),
        hours=hours,
    )


def render_invitation_text(name: str, link: str, hours: int) -> str:
    return Template(
        (_TEMPLATES / "invitation_email.txt").read_text(encoding="utf-8")
    ).substitute(
        name=" ".join(name.split()),
        link=link,
        hours=hours,
    )


def describe_email_config(s: Settings) -> dict:
    """Return safe diagnostic information without credentials."""
    _, sender = parseaddr(s.email_from)
    domain = sender.rsplit("@", 1)[-1] if "@" in sender else "?"
    return {
        "provider": s.email_provider,
        "sender_domain": domain,
        "frontend_host": urlparse(s.frontend_base_url).netloc,
    }


class DevOutboxSender:
    """Development-only email outbox."""

    provider = "dev_outbox"

    def send(
        self,
        to: str,
        subject: str,
        body_html: str,
        text: str | None = None,
    ) -> str | None:
        if get_settings().app_env == "production":
            raise EmailDeliveryError("dev_outbox_disabled_in_production")

        out = Path(__file__).resolve().parents[2] / ".dev_outbox"
        out.mkdir(parents=True, exist_ok=True)

        safe_name = re.sub(r"[^a-zA-Z0-9_.@-]", "_", to)
        (out / f"{safe_name.replace('@', '_at_')}.html").write_text(
            body_html, encoding="utf-8"
        )

        if text:
            (out / f"{safe_name.replace('@', '_at_')}.txt").write_text(
                text, encoding="utf-8"
            )

        log.info("invitation written to development outbox")
        return None


class ResendSender:
    """Sends email through the Resend HTTP API."""

    provider = "resend"

    def __init__(
        self,
        settings: Settings | None = None,
        transport: httpx.BaseTransport | None = None,
    ):
        self._s = settings or get_settings()
        self._transport = transport

        problems = email_config_problems(self._s)
        if self._s.email_provider != "resend" or problems:
            log.error(
                "Resend email configuration is invalid: %s",
                " ".join(problems) or "provider mismatch",
            )
            raise EmailDeliveryError("email_not_configured")

    @staticmethod
    def _error_code(r: httpx.Response) -> str:
        code = f"provider_http_{r.status_code}"
        try:
            data = r.json()
            name = data.get("name") if isinstance(data, dict) else None
        except ValueError:
            return code

        if isinstance(name, str) and _ERROR_NAME.fullmatch(name):
            return f"{code}_{name}"

        return code

    def send(
        self,
        to: str,
        subject: str,
        body_html: str,
        text: str | None = None,
    ) -> str | None:
        payload = {
            "from": self._s.email_from,
            "to": [to],
            "subject": subject,
            "html": body_html,
        }
        if text:
            payload["text"] = text

        key = self._s.resend_api_key
        if not key:
            raise EmailDeliveryError("email_not_configured")

        headers = {
            "Authorization": f"Bearer {key.get_secret_value().strip()}"
        }

        try:
            with httpx.Client(
                timeout=httpx.Timeout(10.0, connect=5.0),
                transport=self._transport,
                follow_redirects=False,
            ) as client:
                response = client.post(
                    RESEND_URL, headers=headers, json=payload
                )
        except httpx.TimeoutException:
            raise EmailDeliveryError("provider_timeout") from None
        except httpx.HTTPError:
            raise EmailDeliveryError("provider_unreachable") from None

        if not 200 <= response.status_code < 300:
            raise EmailDeliveryError(self._error_code(response))

        try:
            message_id = response.json().get("id")
        except (ValueError, AttributeError):
            message_id = None

        if not isinstance(message_id, str) or not message_id:
            raise EmailDeliveryError("provider_unexpected_response")

        return message_id


class GmailSender:
    """Sends email through Gmail SMTP with STARTTLS."""

    provider = "gmail"

    def __init__(self, settings: Settings | None = None):
        self._s = settings or get_settings()

        problems = email_config_problems(self._s)
        if self._s.email_provider != "gmail" or problems:
            log.error(
                "Gmail email configuration is invalid: %s",
                " ".join(problems) or "provider mismatch",
            )
            raise EmailDeliveryError("email_not_configured")

        self._username = (self._s.email_username or "").strip()
        self._password = self._s.email_password.get_secret_value()

        # Gmail SMTP with STARTTLS uses port 587.
        if self._s.email_port != 587:
            raise EmailDeliveryError("smtp_invalid_port")

    def send(
        self,
        to: str,
        subject: str,
        body_html: str,
        text: str | None = None,
    ) -> str | None:
        recipient = to.strip()
        if not recipient or "\r" in recipient or "\n" in recipient:
            raise EmailDeliveryError("smtp_invalid_recipient")

        message = EmailMessage()
        message["From"] = self._s.email_from
        message["To"] = recipient
        message["Subject"] = subject
        message["Message-ID"] = make_msgid()

        message.set_content(
            text or "Please open this email in an HTML-capable email client."
        )
        message.add_alternative(body_html, subtype="html")

        try:
            context = ssl.create_default_context()

            with smtplib.SMTP(
                self._s.email_host,
                self._s.email_port,
                timeout=15,
            ) as smtp:
                smtp.ehlo()
                smtp.starttls(context=context)
                smtp.ehlo()
                smtp.login(self._username, self._password)

                refused = smtp.send_message(message)
                if refused:
                    # Do not include recipient addresses or server responses
                    # in logs or exception messages.
                    raise EmailDeliveryError("smtp_recipient_rejected")

        except EmailDeliveryError:
            raise
        except smtplib.SMTPAuthenticationError:
            log.warning("Gmail SMTP authentication failed")
            raise EmailDeliveryError("smtp_auth_failed") from None
        except smtplib.SMTPRecipientsRefused:
            raise EmailDeliveryError("smtp_recipient_rejected") from None
        except smtplib.SMTPConnectError:
            raise EmailDeliveryError("smtp_connection_failed") from None
        except (TimeoutError, OSError):
            log.warning("Gmail SMTP connection failed or timed out")
            raise EmailDeliveryError("smtp_unreachable") from None
        except smtplib.SMTPException:
            log.warning("Gmail SMTP delivery failed")
            raise EmailDeliveryError("smtp_send_failed") from None

        log.info("email accepted by Gmail SMTP")
        return message["Message-ID"]


@lru_cache
def get_email_sender():
    settings = get_settings()

    if settings.email_provider == "resend":
        return ResendSender(settings)

    if settings.email_provider == "dev_outbox":
        return DevOutboxSender()

    if settings.email_provider == "gmail":
        return GmailSender(settings)

    # Never silently fall back to another provider.
    raise EmailDeliveryError("email_not_configured")
