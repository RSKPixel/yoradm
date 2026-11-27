"""Add by-product rate overrides to yoradm_orid_monthly_opening.

Monthly Summary → Production: Orid Dhall Split / Rejection / Husk rates
(per quintal). NULL means use the month's lot-weighted rate.

Revision ID: 0058_orid_byproduct_rates
Revises: 0057_mobile_access
Create Date: 2026-11-27
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0058_orid_byproduct_rates"
down_revision: Union[str, None] = "0057_mobile_access"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = "yoradm_orid_monthly_opening"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("split_rate", sa.Float(), nullable=True))
    op.add_column(TABLE, sa.Column("rejection_rate", sa.Float(), nullable=True))
    op.add_column(TABLE, sa.Column("husk_rate", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column(TABLE, "husk_rate")
    op.drop_column(TABLE, "rejection_rate")
    op.drop_column(TABLE, "split_rate")
