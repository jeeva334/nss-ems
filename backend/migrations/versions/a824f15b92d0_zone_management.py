"""add canonical zones and wage configurations

Revision ID: a824f15b92d0
Revises: d41b8c73a920
Create Date: 2026-10-24 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "a824f15b92d0"
down_revision: Union[str, None] = "d41b8c73a920"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "zones",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("code", sa.String(length=1), nullable=False),
        sa.Column("name", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "(code = 'A' AND name = 'Zone A') OR (code = 'B' AND name = 'Zone B') OR (code = 'C' AND name = 'Zone C')",
            name=op.f("ck_zones_identity_valid"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_zones")),
        sa.UniqueConstraint("code", name=op.f("uq_zones_code")),
        sa.UniqueConstraint("name", name=op.f("uq_zones_name")),
    )
    # Upsert makes the seed safe to re-run in recovery or local setup scripts.
    op.execute("""
        INSERT INTO zones (code, name) VALUES ('A', 'Zone A'), ('B', 'Zone B'), ('C', 'Zone C')
        ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
    """)

    op.create_table(
        "zone_wage_rates",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("zone_id", sa.BigInteger(), nullable=False),
        sa.Column("worker_category", sa.String(length=20), nullable=False),
        sa.Column("daily_wages", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("basic_rate", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("da_rate", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("ot_wage", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("worker_category IN ('Skilled', 'Semi-Skilled', 'Unskilled')",
                           name=op.f("ck_zone_wage_rates_worker_category_valid")),
        sa.CheckConstraint("daily_wages >= 0 AND basic_rate >= 0 AND da_rate >= 0 AND ot_wage >= 0",
                           name=op.f("ck_zone_wage_rates_rates_nonnegative")),
        sa.ForeignKeyConstraint(["zone_id"], ["zones.id"], name=op.f("fk_zone_wage_rates_zone_id_zones"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_zone_wage_rates")),
        sa.UniqueConstraint("zone_id", "worker_category", name=op.f("uq_zone_wage_rates_zone_category")),
    )
    op.create_index("ix_zone_wage_rates_zone_id", "zone_wage_rates", ["zone_id"], unique=False)

    # Preserve existing client assignments by converting their canonical zone names to IDs.
    op.add_column("clients", sa.Column("zone_id", sa.BigInteger(), nullable=True))
    op.execute("""
        UPDATE clients AS client
        SET zone_id = zones.id
        FROM zones
        WHERE client.zone = zones.name
    """)
    op.drop_constraint(op.f("ck_clients_zone_valid"), "clients", type_="check")
    op.drop_column("clients", "zone")
    op.create_foreign_key(op.f("fk_clients_zone_id_zones"), "clients", "zones", ["zone_id"], ["id"])
    op.create_index("ix_clients_zone_id", "clients", ["zone_id"], unique=False)


def downgrade() -> None:
    op.add_column("clients", sa.Column("zone", sa.String(length=20), nullable=True))
    op.execute("""
        UPDATE clients AS client
        SET zone = zones.name
        FROM zones
        WHERE client.zone_id = zones.id
    """)
    op.drop_index("ix_clients_zone_id", table_name="clients")
    op.drop_constraint(op.f("fk_clients_zone_id_zones"), "clients", type_="foreignkey")
    op.drop_column("clients", "zone_id")
    op.drop_index("ix_zone_wage_rates_zone_id", table_name="zone_wage_rates")
    op.drop_table("zone_wage_rates")
    op.drop_table("zones")
    op.create_check_constraint("zone_valid", "clients", "zone IS NULL OR zone IN ('Zone A', 'Zone B', 'Zone C')")
