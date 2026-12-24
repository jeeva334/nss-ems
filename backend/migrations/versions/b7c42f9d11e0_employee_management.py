"""add employee management records

Revision ID: b7c42f9d11e0
Revises: a824f15b92d0
Create Date: 2026-10-24 00:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "b7c42f9d11e0"
down_revision: Union[str, None] = "a824f15b92d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, None] = None


def upgrade() -> None:
    op.execute("CREATE SEQUENCE employee_code_seq START 1")
    op.execute(
        """
        CREATE FUNCTION next_employee_code() RETURNS text AS $$
        DECLARE n bigint;
        BEGIN
            n := nextval('employee_code_seq');
            RETURN 'NSS' || lpad(n::text, 4, '0');
        END;
        $$ LANGUAGE plpgsql VOLATILE
        """
    )
    op.create_table(
        "employees",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("employee_code", sa.String(length=20), server_default=sa.text("next_employee_code()"), nullable=False),
        sa.Column("first_name", sa.String(length=80), nullable=True),
        sa.Column("last_name", sa.String(length=80), nullable=True),
        sa.Column("age", sa.SmallInteger(), nullable=True),
        sa.Column("designation", sa.String(length=150), nullable=True),
        sa.Column("date_of_joining", sa.Date(), nullable=True),
        sa.Column("client_id", sa.BigInteger(), nullable=True),
        sa.Column("location", sa.String(length=150), nullable=True),
        sa.Column("worker_category", sa.String(length=20), nullable=True),
        sa.Column("supervisor_id", sa.BigInteger(), nullable=True),
        sa.Column("mobile_number", sa.String(length=10), nullable=True),
        sa.Column("aadhaar_ciphertext", postgresql.BYTEA(), nullable=True),
        sa.Column("aadhaar_last4", sa.String(length=4), nullable=True),
        sa.Column("epfo_ciphertext", postgresql.BYTEA(), nullable=True),
        sa.Column("epfo_last4", sa.String(length=4), nullable=True),
        sa.Column("esic_ciphertext", postgresql.BYTEA(), nullable=True),
        sa.Column("esic_last4", sa.String(length=4), nullable=True),
        sa.Column("bank_account_ciphertext", postgresql.BYTEA(), nullable=True),
        sa.Column("bank_account_last4", sa.String(length=4), nullable=True),
        sa.Column("ifsc_code", sa.String(length=11), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("is_valid", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("created_by_user_id", sa.BigInteger(), nullable=True),
        sa.Column("updated_by_user_id", sa.BigInteger(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("employee_code ~ '^NSS[0-9]{4,}$'", name="ck_employees_employee_code_format"),
        sa.CheckConstraint("age IS NULL OR age BETWEEN 18 AND 100", name="ck_employees_age_range"),
        sa.CheckConstraint(
            "worker_category IS NULL OR worker_category IN ('Skilled', 'Semi-Skilled', 'Unskilled')",
            name="ck_employees_worker_category_valid",
        ),
        sa.CheckConstraint(
            "ifsc_code IS NULL OR ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'",
            name="ck_employees_ifsc_valid",
        ),
        sa.ForeignKeyConstraint(["client_id"], ["clients.id"], name="fk_employees_client_id_clients", ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["supervisor_id"], ["users.id"], name="fk_employees_supervisor_id_users", ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], name="fk_employees_created_by_user_id_users", ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["updated_by_user_id"], ["users.id"], name="fk_employees_updated_by_user_id_users", ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id", name="pk_employees"),
        sa.UniqueConstraint("employee_code", name="uq_employees_employee_code"),
    )
    op.create_index("ix_employees_client_id", "employees", ["client_id"], unique=False)
    op.create_index("ix_employees_supervisor_id", "employees", ["supervisor_id"], unique=False)
    op.create_index("ix_employees_is_active", "employees", ["is_active"], unique=False)
    op.create_index("ix_employees_is_valid", "employees", ["is_valid"], unique=False)
    op.create_index("ix_employees_name", "employees", ["first_name", "last_name"], unique=False)
    op.execute(
        """
        CREATE FUNCTION forbid_employee_code_change() RETURNS trigger AS $$
        BEGIN
            IF NEW.employee_code IS DISTINCT FROM OLD.employee_code THEN
                RAISE EXCEPTION 'employee_code is immutable';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        "CREATE TRIGGER employees_code_immutable BEFORE UPDATE ON employees "
        "FOR EACH ROW EXECUTE FUNCTION forbid_employee_code_change()"
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER employees_code_immutable ON employees")
    op.execute("DROP FUNCTION forbid_employee_code_change()")
    op.drop_index("ix_employees_name", table_name="employees")
    op.drop_index("ix_employees_is_valid", table_name="employees")
    op.drop_index("ix_employees_is_active", table_name="employees")
    op.drop_index("ix_employees_supervisor_id", table_name="employees")
    op.drop_index("ix_employees_client_id", table_name="employees")
    op.drop_table("employees")
    op.execute("DROP FUNCTION next_employee_code()")
    op.execute("DROP SEQUENCE employee_code_seq")
