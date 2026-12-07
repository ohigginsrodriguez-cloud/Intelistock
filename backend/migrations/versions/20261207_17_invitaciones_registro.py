"""Invitaciones de un solo uso para crear cuenta y negocio.

Revision ID: 20261207_17
Revises: 20261207_16
"""

import sqlalchemy as sa
from alembic import op

revision = "20261207_17"
down_revision = "20261207_16"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "invitaciones_registro",
        sa.Column("invitacion_id", sa.Integer(), primary_key=True),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("nombre_negocio_sugerido", sa.String(length=150)),
        sa.Column(
            "creado_por",
            sa.Integer(),
            sa.ForeignKey("usuarios.usuario_id"),
            nullable=False,
        ),
        sa.Column("expira_en", sa.TIMESTAMP(), nullable=False),
        sa.Column("usado_en", sa.TIMESTAMP()),
        sa.Column(
            "negocio_creado_id",
            sa.Integer(),
            sa.ForeignKey("negocios.negocio_id"),
        ),
        sa.Column("creado_en", sa.TIMESTAMP(), nullable=False),
    )
    op.create_index(
        "ix_invitaciones_registro_token_hash",
        "invitaciones_registro",
        ["token_hash"],
        unique=True,
    )


def downgrade():
    op.drop_index(
        "ix_invitaciones_registro_token_hash",
        table_name="invitaciones_registro",
    )
    op.drop_table("invitaciones_registro")
