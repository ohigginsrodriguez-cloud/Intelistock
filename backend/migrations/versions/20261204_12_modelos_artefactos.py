"""Registro versionado de artefactos ML activos.

Revision ID: 20261204_12
Revises: 20261203_11
"""

from alembic import op
import sqlalchemy as sa


revision = "20261204_12"
down_revision = "20261203_11"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "modelos_artefactos",
        sa.Column("artefacto_id", sa.Integer(), primary_key=True),
        sa.Column(
            "negocio_id",
            sa.Integer(),
            sa.ForeignKey("negocios.negocio_id"),
            nullable=False,
        ),
        sa.Column(
            "producto_id",
            sa.Integer(),
            sa.ForeignKey("productos.producto_id"),
            nullable=False,
        ),
        sa.Column(
            "trabajo_id",
            sa.Integer(),
            sa.ForeignKey("trabajos_entrenamiento.trabajo_id"),
            nullable=False,
        ),
        sa.Column("ruta_relativa", sa.String(500), nullable=False),
        sa.Column("contrato_version", sa.String(80), nullable=False),
        sa.Column("creado_en", sa.TIMESTAMP(), nullable=False),
        sa.Column(
            "activo", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
        sa.UniqueConstraint(
            "trabajo_id",
            "producto_id",
            name="uq_modelos_artefactos_trabajo_producto",
        ),
    )
    op.create_index(
        "uq_modelos_artefactos_activo",
        "modelos_artefactos",
        ["negocio_id", "producto_id"],
        unique=True,
        postgresql_where=sa.text("activo"),
        sqlite_where=sa.text("activo = 1"),
    )


def downgrade():
    op.drop_index(
        "uq_modelos_artefactos_activo",
        table_name="modelos_artefactos",
    )
    op.drop_table("modelos_artefactos")
