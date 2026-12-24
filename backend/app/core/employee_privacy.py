import hashlib
import hmac
import secrets

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import get_settings

_AAD = b"nss-manpower-employee-pii-v1"


def _encryption_key() -> bytes:
    settings = get_settings()
    configured = settings.employee_pii_encryption_key
    if configured is not None:
        return bytes.fromhex(configured.get_secret_value())

    # Local and test environments can run without a separate key; production requires one.
    # Set EMPLOYEE_PII_ENCRYPTION_KEY before storing real employee data in any environment.
    secret = settings.secret_key.get_secret_value().encode("utf-8")
    return hmac.new(secret, b"employee-pii-encryption-v1", hashlib.sha256).digest()


def encrypt_value(value: str) -> bytes:
    nonce = secrets.token_bytes(12)
    return nonce + AESGCM(_encryption_key()).encrypt(nonce, value.encode("utf-8"), _AAD)


def decrypt_value(value: bytes | None) -> str | None:
    if value is None or len(value) <= 12:
        return None
    try:
        decrypted = AESGCM(_encryption_key()).decrypt(value[:12], value[12:], _AAD)
        return decrypted.decode("utf-8")
    except (InvalidTag, UnicodeDecodeError, ValueError):
        return None


def mask_last4(value: bytes | None, last4: str | None) -> str | None:
    return None if value is None or last4 is None else "******" + last4
