from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings
from app.db.url import normalize_database_url

_settings = get_settings()
_database_url = normalize_database_url(_settings.database_url.get_secret_value())

engine = create_engine(
    _database_url,
    pool_size=_settings.db_pool_size,
    max_overflow=_settings.db_max_overflow,
    pool_pre_ping=True,
    pool_timeout=10,
    # The URL normalizer requires TLS for Supabase hosts and is shared with Alembic.
    connect_args={"options": "-c timezone=utc -c statement_timeout=15000"},
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    with SessionLocal() as session:
        yield session
