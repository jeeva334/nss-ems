from datetime import datetime
from decimal import Decimal

from sqlalchemy import (BigInteger, CheckConstraint, DateTime, ForeignKey, Identity, Index, Numeric, String,
                        UniqueConstraint, func)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.constants import WORKER_CATEGORIES, ZONE_DEFINITIONS, sql_in
from app.db.base import Base


_zone_identity_check = " OR ".join(f"(code = '{code}' AND name = '{name}')" for code, name in ZONE_DEFINITIONS)


class Zone(Base):
    __tablename__ = "zones"
    __table_args__ = (
        UniqueConstraint("code", name="uq_zones_code"),
        UniqueConstraint("name", name="uq_zones_name"),
        CheckConstraint(_zone_identity_check, name="identity_valid"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    code: Mapped[str] = mapped_column(String(1), nullable=False)
    name: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    wage_rates: Mapped[list["ZoneWageRate"]] = relationship(back_populates="zone", cascade="all, delete-orphan")


class ZoneWageRate(Base):
    __tablename__ = "zone_wage_rates"
    __table_args__ = (
        UniqueConstraint("zone_id", "worker_category", name="uq_zone_wage_rates_zone_category"),
        CheckConstraint(f"worker_category IN ({sql_in(WORKER_CATEGORIES)})", name="worker_category_valid"),
        CheckConstraint("daily_wages >= 0 AND basic_rate >= 0 AND da_rate >= 0 AND ot_wage >= 0", name="rates_nonnegative"),
        Index("ix_zone_wage_rates_zone_id", "zone_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    zone_id: Mapped[int] = mapped_column(ForeignKey("zones.id", ondelete="CASCADE"), nullable=False)
    worker_category: Mapped[str] = mapped_column(String(20), nullable=False)
    daily_wages: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    basic_rate: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    da_rate: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    ot_wage: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    zone: Mapped[Zone] = relationship(back_populates="wage_rates")
