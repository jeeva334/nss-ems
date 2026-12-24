from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (BigInteger, CheckConstraint, Date, DateTime, ForeignKey, Identity, Index,
                        Numeric, String, UniqueConstraint, func, text)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AttendanceRecord(Base):
    __tablename__ = "attendance_records"
    __table_args__ = (
        UniqueConstraint("employee_id", "client_id", "attendance_date", name="uq_attendance_employee_client_date"),
        CheckConstraint("status IN ('P', 'A', 'WO', 'L', 'H')", name="status_valid"),
        CheckConstraint("duty_hours >= 0 AND duty_hours <= 24", name="duty_hours_range"),
        CheckConstraint("overtime_hours >= 0 AND overtime_hours <= 24", name="overtime_hours_range"),
        Index("ix_attendance_client_date", "client_id", "attendance_date"),
        Index("ix_attendance_employee_date", "employee_id", "attendance_date"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False)
    # This preserves which client owned the attendance when the employee is later reassigned.
    client_id: Mapped[int] = mapped_column(ForeignKey("clients.id", ondelete="RESTRICT"), nullable=False)
    attendance_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(2), nullable=False)
    duty_hours: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, server_default=text("0"))
    overtime_hours: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, server_default=text("0"))
    created_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    updated_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False,
                                                  server_default=func.now(), onupdate=func.now())
