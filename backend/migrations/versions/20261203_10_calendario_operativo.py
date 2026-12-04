"""Calendario operativo manual por negocio.

Esta migración depende de integrar primero la rama import-hardening, que aporta
la revisión 20261203_09.

Revision ID: 20261203_10
Revises: 20261203_09
"""

from alembic import op
import sqlalchemy as sa


revision = "20261203_10"
down_revision = "20261203_09"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "calendario_operativo",
        sa.Column("calendario_operativo_id", sa.Integer(), primary_key=True),
        sa.Column("negocio_id", sa.Integer(), sa.ForeignKey("negocios.negocio_id"), nullable=False),
        sa.Column("fecha", sa.Date(), nullable=False),
        sa.Column("estado", sa.String(20), nullable=False),
        sa.Column("minutos_operativos", sa.Integer()),
        sa.UniqueConstraint("negocio_id", "fecha", name="uq_calendario_operativo_negocio_fecha"),
        sa.CheckConstraint(
            "estado IN ('abierto', 'cerrado', 'horario_reducido', 'sin_dato')",
            name="ck_calendario_operativo_estado",
        ),
        sa.CheckConstraint(
            "minutos_operativos IS NULL OR minutos_operativos >= 0",
            name="ck_calendario_operativo_minutos",
        ),
    )


def downgrade():
    op.drop_table("calendario_operativo")
