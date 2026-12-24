"""Safe PostgreSQL URL normalization for SQLAlchemy and Supabase."""

from sqlalchemy.engine import URL, make_url


_SUPPORTED_DRIVER_NAMES = {
    "postgres",
    "postgresql",
    "postgresql+psycopg",
    # Older examples often use psycopg2. This project installs psycopg 3.
    "postgresql+psycopg2",
}
_SSL_MODES = {"require", "verify-ca", "verify-full"}


def normalize_database_url(value: str) -> URL:
    """Use the installed psycopg 3 driver and require SSL for Supabase hosts.

    Errors deliberately omit the submitted value because it contains secrets.
    """
    try:
        url = make_url(value)
    except Exception:
        raise ValueError("DATABASE_URL must be a valid database URL.") from None

    if url.drivername not in _SUPPORTED_DRIVER_NAMES:
        raise ValueError("DATABASE_URL must use PostgreSQL with the psycopg driver.")

    url = url.set(drivername="postgresql+psycopg")
    host = (url.host or "").lower()
    if host.endswith((".pooler.supabase.com", ".supabase.co")):
        query = dict(url.query)
        sslmode = str(query.get("sslmode", "")).lower()
        if sslmode not in _SSL_MODES:
            query["sslmode"] = "require"
            url = url.set(query=query)

    return url
