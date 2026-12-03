"""Contadores persistentes de intentos de acceso por cuenta.

Revision ID: 20261203_05
Revises: 20261202_04
"""

from alembic import op
import sqlalchemy as sa

revision = "20261203_05"
down_revision = "20261202_04"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "intentos_login",
        sa.Column(
            "usuario_id", sa.Integer(),
            sa.ForeignKey("usuarios.usuario_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("fallos", sa.Integer(), nullable=False),
        sa.Column("inicio_ventana", sa.TIMESTAMP(), nullable=False),
        sa.Column("bloqueado_hasta", sa.TIMESTAMP()),
    )


def downgrade():
    op.drop_table("intentos_login")
