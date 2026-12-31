"""custom zone configuration

Revision ID: 7ef5a3aaab3b
Revises: 6e1c8d4a2b70
"""

from alembic import op
import sqlalchemy as sa


revision = "7ef5a3aaab3b"
down_revision = "6e1c8d4a2b70"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Remove the constraint that only permits Zone A, Zone B and Zone C.
    op.drop_constraint(
        op.f("ck_zones_identity_valid"),
        "zones",
        type_="check",
    )

    # Allow longer custom zone codes and names.
    op.alter_column(
        "zones",
        "code",
        existing_type=sa.String(length=1),
        type_=sa.String(length=12),
        existing_nullable=False,
    )

    op.alter_column(
        "zones",
        "name",
        existing_type=sa.String(length=20),
        type_=sa.String(length=100),
        existing_nullable=False,
    )

    # Add optional description and active/inactive status.
    op.add_column(
        "zones",
        sa.Column("description", sa.String(length=500), nullable=True),
    )

    op.add_column(
        "zones",
        sa.Column(
            "is_active",
            sa.Boolean(),
            server_default=sa.true(),
            nullable=False,
        ),
    )


def downgrade() -> None:
    # Prevent data loss if custom zones or changed settings exist.
    connection = op.get_bind()

    unsafe_count = connection.execute(
        sa.text(
            """
            SELECT COUNT(*)
            FROM zones
            WHERE NOT (
                (code = 'A' AND name = 'Zone A')
                OR (code = 'B' AND name = 'Zone B')
                OR (code = 'C' AND name = 'Zone C')
            )
            OR description IS NOT NULL
            OR is_active IS NOT TRUE
            """
        )
    ).scalar_one()

    if unsafe_count:
        raise RuntimeError(
            "Cannot downgrade: custom zones or modified zone settings exist."
        )

    op.drop_column("zones", "is_active")
    op.drop_column("zones", "description")

    op.alter_column(
        "zones",
        "code",
        existing_type=sa.String(length=12),
        type_=sa.String(length=1),
        existing_nullable=False,
    )

    op.alter_column(
        "zones",
        "name",
        existing_type=sa.String(length=100),
        type_=sa.String(length=20),
        existing_nullable=False,
    )

    # Restore the original predefined-zone restriction.
    op.create_check_constraint(
        op.f("ck_zones_identity_valid"),
        "zones",
        """
        (code = 'A' AND name = 'Zone A')
        OR (code = 'B' AND name = 'Zone B')
        OR (code = 'C' AND name = 'Zone C')
        """,
    )