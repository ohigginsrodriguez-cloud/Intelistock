"""Bitácora de acciones de seguridad y administración.

Revision ID: 20261203_07
Revises: 20261203_06
"""

from alembic import op
import sqlalchemy as sa

revision = "20261203_07"
down_revision = "20261203_06"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "eventos_auditoria",
        sa.Column("evento_id", sa.Integer(), primary_key=True),
        sa.Column("fecha_hora", sa.TIMESTAMP(), nullable=False),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("usuarios.usuario_id")),
        sa.Column("negocio_id", sa.Integer(), sa.ForeignKey("negocios.negocio_id")),
        sa.Column("accion", sa.String(80), nullable=False),
        sa.Column("recurso", sa.String(50), nullable=False),
        sa.Column("recurso_id", sa.Integer()),
        sa.Column("detalle", sa.JSON()),
    )


def downgrade():
    op.drop_table("eventos_auditoria")
