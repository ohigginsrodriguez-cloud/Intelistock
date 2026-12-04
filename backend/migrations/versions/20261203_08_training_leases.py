"""Lease y heartbeat para trabajos ML.

Revision ID: 20261203_08
Revises: 20261203_07
"""

import sqlalchemy as sa
from alembic import op

revision = "20261203_08"
down_revision = "20261203_07"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("trabajos_entrenamiento", sa.Column("ultimo_latido", sa.TIMESTAMP()))
    op.add_column("trabajos_entrenamiento", sa.Column("lease_id", sa.String(64)))


def downgrade():
    op.drop_column("trabajos_entrenamiento", "lease_id")
    op.drop_column("trabajos_entrenamiento", "ultimo_latido")
