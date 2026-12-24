"""add client organization information

Revision ID: d41b8c73a920
Revises: 5320ecfa7b4b
Create Date: 2026-10-24 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d41b8c73a920"
down_revision: Union[str, None] = "5320ecfa7b4b"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Existing codes become optional reference numbers; the unique constraint stays in place.
    op.alter_column("clients", "client_code", existing_type=sa.String(length=30), nullable=True)
    op.add_column("clients", sa.Column("is_active", sa.Boolean(), nullable=True))
    op.execute("UPDATE clients SET is_active = (status = 'ACTIVE')")
    op.alter_column("clients", "is_active", existing_type=sa.Boolean(), nullable=False, server_default=sa.true())
    op.drop_index("ix_clients_status", table_name="clients")
    op.create_index("ix_clients_is_active", "clients", ["is_active"], unique=False)
    op.drop_constraint(op.f("ck_clients_status_valid"), "clients", type_="check")
    op.drop_column("clients", "status")
    op.add_column("clients", sa.Column("legal_name", sa.String(length=200), nullable=True))
    op.add_column("clients", sa.Column("gstin", sa.String(length=15), nullable=True))
    op.add_column("clients", sa.Column("address_line2", sa.String(length=500), nullable=True))
    op.add_column("clients", sa.Column("location", sa.String(length=150), nullable=True))
    op.add_column("clients", sa.Column("zone", sa.String(length=20), nullable=True))
    op.add_column("clients", sa.Column("state", sa.String(length=50), nullable=True))
    op.add_column("clients", sa.Column("pincode", sa.String(length=6), nullable=True))
    op.add_column("clients", sa.Column("services", sa.Text(), nullable=True))

    zones = "'Zone A', 'Zone B', 'Zone C'"
    states = (
        "'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', "
        "'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', "
        "'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', "
        "'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', "
        "'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', "
        "'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'"
    )
    op.create_check_constraint("zone_valid", "clients", f"zone IS NULL OR zone IN ({zones})")
    op.create_check_constraint("state_valid", "clients", f"state IS NULL OR state IN ({states})")
    op.create_check_constraint(
        "gstin_valid", "clients",
        "gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'",
    )
    op.create_check_constraint("pincode_valid", "clients", "pincode IS NULL OR pincode ~ '^[0-9]{6}$'")


def downgrade() -> None:
    # Restore the old NOT NULL contract by assigning a reversible-safe legacy code to rows
    # created without a reference number after this migration.
    op.execute("UPDATE clients SET client_code = 'LEGACY-' || id::text WHERE client_code IS NULL")
    op.alter_column("clients", "client_code", existing_type=sa.String(length=30), nullable=False)
    op.add_column("clients", sa.Column("status", sa.String(length=20), nullable=True))
    op.execute("UPDATE clients SET status = CASE WHEN is_active THEN 'ACTIVE' ELSE 'INACTIVE' END")
    op.alter_column("clients", "status", existing_type=sa.String(length=20), nullable=False, server_default="ACTIVE")
    op.create_check_constraint("status_valid", "clients", "status IN ('ACTIVE', 'INACTIVE')")
    op.drop_index("ix_clients_is_active", table_name="clients")
    op.create_index("ix_clients_status", "clients", ["status"], unique=False)
    op.drop_column("clients", "is_active")
    op.drop_constraint(op.f("ck_clients_pincode_valid"), "clients", type_="check")
    op.drop_constraint(op.f("ck_clients_gstin_valid"), "clients", type_="check")
    op.drop_constraint(op.f("ck_clients_state_valid"), "clients", type_="check")
    op.drop_constraint(op.f("ck_clients_zone_valid"), "clients", type_="check")
    op.drop_column("clients", "services")
    op.drop_column("clients", "pincode")
    op.drop_column("clients", "state")
    op.drop_column("clients", "zone")
    op.drop_column("clients", "location")
    op.drop_column("clients", "address_line2")
    op.drop_column("clients", "gstin")
    op.drop_column("clients", "legal_name")
