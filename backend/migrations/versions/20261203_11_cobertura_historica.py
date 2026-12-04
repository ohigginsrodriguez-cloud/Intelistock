"""Confirmaciones administrativas de cobertura histórica.

Revision ID: 20261203_11
Revises: 20261203_10
"""

from alembic import op
import sqlalchemy as sa


revision = "20261203_11"
down_revision = "20261203_10"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "coberturas_historicas",
        sa.Column("cobertura_id", sa.Integer(), primary_key=True),
        sa.Column("negocio_id", sa.Integer(), sa.ForeignKey("negocios.negocio_id"), nullable=False),
        sa.Column("fecha_desde", sa.Date(), nullable=False),
        sa.Column("fecha_hasta", sa.Date(), nullable=False),
        sa.Column("estado", sa.String(20), nullable=False),
        sa.Column("confirmado_por", sa.Integer(), sa.ForeignKey("usuarios.usuario_id"), nullable=False),
        sa.Column("confirmado_en", sa.TIMESTAMP(), nullable=False),
        sa.CheckConstraint(
            "fecha_desde <= fecha_hasta",
            name="ck_coberturas_historicas_rango",
        ),
    )


def downgrade():
    op.drop_table("coberturas_historicas")
