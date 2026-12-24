from datetime import date, datetime

from sqlalchemy import (BigInteger, Boolean, CheckConstraint, Date, DateTime, ForeignKey, Identity,
                        Index, LargeBinary, SmallInteger, String, UniqueConstraint, func, text, true)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.constants import WORKER_CATEGORIES, sql_in
from app.db.base import Base


class Employee(Base):
    __tablename__ = "employees"
    __table_args__ = (
        UniqueConstraint("employee_code", name="uq_employees_employee_code"),
        CheckConstraint("employee_code ~ '^NSS[0-9]{4,}$'", name="employee_code_format"),
        CheckConstraint("age IS NULL OR age BETWEEN 18 AND 100", name="age_range"),
        CheckConstraint(
            f"worker_category IS NULL OR worker_category IN ({sql_in(WORKER_CATEGORIES)})",
            name="worker_category_valid",
        ),
        CheckConstraint(
            "ifsc_code IS NULL OR ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'",
            name="ifsc_valid",
        ),
        Index("ix_employees_client_id", "client_id"),
        Index("ix_employees_supervisor_id", "supervisor_id"),
        Index("ix_employees_is_active", "is_active"),
        Index("ix_employees_is_valid", "is_valid"),
        Index("ix_employees_name", "first_name", "last_name"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    employee_code: Mapped[str] = mapped_column(String(20), nullable=False,
                                                server_default=text("next_employee_code()"))
    first_name: Mapped[str | None] = mapped_column(String(80))
    last_name: Mapped[str | None] = mapped_column(String(80))
    age: Mapped[int | None] = mapped_column(SmallInteger)
    designation: Mapped[str | None] = mapped_column(String(150))
    date_of_joining: Mapped[date | None] = mapped_column(Date)

    # No separate location table exists; the client record supplies the available work location.
    client_id: Mapped[int | None] = mapped_column(ForeignKey("clients.id", ondelete="SET NULL"))
    location: Mapped[str | None] = mapped_column(String(150))
    worker_category: Mapped[str | None] = mapped_column(String(20))
    supervisor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    mobile_number: Mapped[str | None] = mapped_column(String(10))
    aadhaar_ciphertext: Mapped[bytes | None] = mapped_column(LargeBinary)
    aadhaar_last4: Mapped[str | None] = mapped_column(String(4))
    epfo_ciphertext: Mapped[bytes | None] = mapped_column(LargeBinary)
    epfo_last4: Mapped[str | None] = mapped_column(String(4))
    esic_ciphertext: Mapped[bytes | None] = mapped_column(LargeBinary)
    esic_last4: Mapped[str | None] = mapped_column(String(4))
    bank_account_ciphertext: Mapped[bytes | None] = mapped_column(LargeBinary)
    bank_account_last4: Mapped[str | None] = mapped_column(String(4))
    ifsc_code: Mapped[str | None] = mapped_column(String(11))

    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=true())
    is_valid: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    updated_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False,
                                                  server_default=func.now(), onupdate=func.now())

    @property
    def full_name(self) -> str:
        return " ".join(part for part in (self.first_name, self.last_name) if part).strip()


