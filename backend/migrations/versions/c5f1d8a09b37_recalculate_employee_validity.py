"""recalculate employee validity using all required employee details

Revision ID: c5f1d8a09b37
Revises: b7c42f9d11e0
Create Date: 2026-10-24 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op


revision: str = "c5f1d8a09b37"
down_revision: Union[str, None] = "b7c42f9d11e0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


_NEW_VALIDITY_SQL = """
UPDATE employees AS e
SET is_valid = COALESCE((
    e.id IS NOT NULL
    AND e.employee_code ~ '^NSS[0-9]{4,}$'
    AND NULLIF(btrim(e.first_name), '') IS NOT NULL
    AND NULLIF(btrim(e.last_name), '') IS NOT NULL
    AND e.age BETWEEN 18 AND 100
    AND length(btrim(COALESCE(e.designation, ''))) >= 2
    AND e.date_of_joining IS NOT NULL
    AND e.date_of_joining <= CURRENT_DATE
    AND EXISTS (
        SELECT 1 FROM clients AS c
        WHERE c.id = e.client_id
          AND c.is_active IS TRUE
          AND NULLIF(btrim(c.location), '') IS NOT NULL
          AND e.location = c.location
    )
    AND e.worker_category IN ('Skilled', 'Semi-Skilled', 'Unskilled')
    AND EXISTS (
        SELECT 1
        FROM supervisor_assignments AS sa
        JOIN users AS u ON u.id = sa.supervisor_id
        WHERE sa.supervisor_id = e.supervisor_id
          AND sa.client_id = e.client_id
          AND u.role = 'SUPERVISOR'
          AND u.status = 'ACTIVE'
    )
    AND e.mobile_number ~ '^[6-9][0-9]{9}$'
    AND e.aadhaar_ciphertext IS NOT NULL AND e.aadhaar_last4 IS NOT NULL
    AND e.epfo_ciphertext IS NOT NULL AND e.epfo_last4 IS NOT NULL
    AND e.esic_ciphertext IS NOT NULL AND e.esic_last4 IS NOT NULL
    AND e.bank_account_ciphertext IS NOT NULL AND e.bank_account_last4 IS NOT NULL
    AND e.ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'
), FALSE)
"""

_LEGACY_VALIDITY_SQL = """
UPDATE employees AS e
SET is_valid = COALESCE((
    e.id IS NOT NULL
    AND e.employee_code ~ '^NSS[0-9]{4,}$'
    AND NULLIF(btrim(e.first_name), '') IS NOT NULL
    AND e.age BETWEEN 18 AND 100
    AND NULLIF(btrim(e.designation), '') IS NOT NULL
    AND e.date_of_joining IS NOT NULL
    AND e.date_of_joining <= CURRENT_DATE
    AND e.mobile_number ~ '^[6-9][0-9]{9}$'
    AND e.aadhaar_ciphertext IS NOT NULL AND e.aadhaar_last4 IS NOT NULL
), FALSE)
"""


def upgrade() -> None:
    op.execute(_NEW_VALIDITY_SQL)


def downgrade() -> None:
    op.execute(_LEGACY_VALIDITY_SQL)
