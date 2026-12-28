from datetime import datetime

from sqlalchemy import (BigInteger, Boolean, CheckConstraint, Computed, DateTime, ForeignKey, ForeignKeyConstraint,
                        Identity, Index, String, Text, UniqueConstraint, case, func, true)
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.constants import INDIAN_STATES_UTS, sql_in
from app.db.base import Base
from app.models.zone import Zone


class Client(Base):
    __tablename__ = "clients"
    __table_args__ = (
        UniqueConstraint("client_code", name="uq_clients_client_code"),
        # Lets supervisor_assignments prove (client, manager) agree.
        UniqueConstraint("id", "manager_id", name="uq_clients_id_manager_id"),
        # Constant generated column + composite FK => manager_id must be a MANAGER user.
        ForeignKeyConstraint(["manager_id", "manager_role"], ["users.id", "users.role"],
                             name="fk_clients_manager_is_manager_users"),
        CheckConstraint(f"state IS NULL OR state IN ({sql_in(INDIAN_STATES_UTS)})", name="state_valid"),
        CheckConstraint("gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'", name="gstin_valid"),
        CheckConstraint("pincode IS NULL OR pincode ~ '^[0-9]{6}$'", name="pincode_valid"),
        Index("ix_clients_manager_id", "manager_id"),
        Index("ix_clients_is_active", "is_active"),
        Index("ix_clients_zone_id", "zone_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    # Legacy API name retained for clients already using client_code. New forms call this Reference No.
    client_code: Mapped[str | None] = mapped_column(
    String(500),
    nullable=True
)
    client_name: Mapped[str] = mapped_column(String(200))
    legal_name: Mapped[str | None] = mapped_column(String(200))
    gstin: Mapped[str | None] = mapped_column(String(15))
    address: Mapped[str | None] = mapped_column(String(500))
    address_line2: Mapped[str | None] = mapped_column(String(500))
    location: Mapped[str | None] = mapped_column(String(150))
    zone_id: Mapped[int | None] = mapped_column(ForeignKey("zones.id"))
    state: Mapped[str | None] = mapped_column(String(50))
    pincode: Mapped[str | None] = mapped_column(String(6))
    services: Mapped[str | None] = mapped_column(Text)
    contact_name: Mapped[str | None] = mapped_column(String(150))
    contact_email: Mapped[str | None] = mapped_column(String(254))
    contact_phone: Mapped[str | None] = mapped_column(String(20))
    # A single column => exactly one current Manager per client, by construction.
    manager_id: Mapped[int | None] = mapped_column(BigInteger)
    manager_role: Mapped[str] = mapped_column(String(20), Computed("'MANAGER'::varchar", persisted=True))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=true())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    zone_record: Mapped[Zone | None] = relationship(lazy="joined")

    # API aliases let old response consumers keep working without storing duplicate data.
    @property
    def reference_no(self) -> str | None:
        return self.client_code

    @property
    def address_line1(self) -> str | None:
        return self.address

    @property
    def email(self) -> str | None:
        return self.contact_email

    @property
    def phone(self) -> str | None:
        return self.contact_phone

    @property
    def zone(self) -> str | None:
        return self.zone_record.name if self.zone_record is not None else None

    @hybrid_property
    def status(self) -> str:
        return "ACTIVE" if self.is_active else "INACTIVE"

    @status.setter
    def status(self, value: str) -> None:
        self.is_active = value == "ACTIVE"

    @status.expression
    def status(cls):
        return case((cls.is_active, "ACTIVE"), else_="INACTIVE")
