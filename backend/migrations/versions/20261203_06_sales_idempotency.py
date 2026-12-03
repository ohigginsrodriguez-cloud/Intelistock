"""Reintentos seguros en la captura manual de ventas.

Revision ID: 20261203_06
Revises: 20261203_05
"""

from alembic import op
import sqlalchemy as sa

revision = "20261203_06"
down_revision = "20261203_05"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("ventas", sa.Column("idempotency_key", sa.String(36)))
    op.add_column("ventas", sa.Column("solicitud_sha256", sa.String(64)))
    op.create_unique_constraint(
        "uq_ventas_negocio_idempotencia", "ventas",
        ["negocio_id", "idempotency_key"],
    )


def downgrade():
    op.drop_constraint("uq_ventas_negocio_idempotencia", "ventas", type_="unique")
    op.drop_column("ventas", "solicitud_sha256")
    op.drop_column("ventas", "idempotency_key")
