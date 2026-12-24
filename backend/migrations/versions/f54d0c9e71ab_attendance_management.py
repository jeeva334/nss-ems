"""add attendance records

Revision ID: f54d0c9e71ab
Revises: c5f1d8a09b37
Create Date: 2026-10-24 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f54d0c9e71ab"
down_revision: Union[str, None] = "c5f1d8a09b37"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "attendance_records",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("employee_id", sa.BigInteger(), nullable=False),
        sa.Column("client_id", sa.BigInteger(), nullable=False),
        sa.Column("attendance_date", sa.Date(), nullable=False),
        sa.Column("status", sa.String(length=2), nullable=False),
        sa.Column("duty_hours", sa.Numeric(precision=5, scale=2), server_default=sa.text("0"), nullable=False),
        sa.Column("overtime_hours", sa.Numeric(precision=5, scale=2), server_default=sa.text("0"), nullable=False),
        sa.Column("created_by_user_id", sa.BigInteger(), nullable=True),
        sa.Column("updated_by_user_id", sa.BigInteger(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("status IN ('P', 'A', 'WO', 'L', 'H')", name="status_valid"),
        sa.CheckConstraint("duty_hours >= 0 AND duty_hours <= 24", name="duty_hours_range"),
        sa.CheckConstraint("overtime_hours >= 0 AND overtime_hours <= 24", name="overtime_hours_range"),
        sa.ForeignKeyConstraint(["employee_id"], ["employees.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["client_id"], ["clients.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["updated_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("employee_id", "client_id", "attendance_date", name="uq_attendance_employee_client_date"),
    )
    op.create_index("ix_attendance_client_date", "attendance_records", ["client_id", "attendance_date"])
    op.create_index("ix_attendance_employee_date", "attendance_records", ["employee_id", "attendance_date"])


def downgrade() -> None:
    op.drop_index("ix_attendance_employee_date", table_name="attendance_records")
    op.drop_index("ix_attendance_client_date", table_name="attendance_records")
    op.drop_table("attendance_records")
