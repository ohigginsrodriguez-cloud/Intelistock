"""Usuarios, membresías por negocio y sesiones revocables.

Revision ID: 20261202_03
Revises: 20261202_02
"""

import sqlalchemy as sa
from alembic import op

revision = "20261202_03"
down_revision = "20261202_02"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "usuarios",
        sa.Column("usuario_id", sa.Integer(), primary_key=True),
        sa.Column("username", sa.String(80), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("activo", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "membresias",
        sa.Column("membresia_id", sa.Integer(), primary_key=True),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("usuarios.usuario_id"), nullable=False),
        sa.Column("negocio_id", sa.Integer(), sa.ForeignKey("negocios.negocio_id"), nullable=False),
        sa.Column("rol", sa.String(20), nullable=False),
        sa.UniqueConstraint("usuario_id", "negocio_id", name="uq_membresia_usuario_negocio"),
        sa.CheckConstraint(
            "rol IN ('usuario', 'administrador', 'superadministrador')",
            name="ck_membresias_rol",
        ),
    )
    op.create_table(
        "sesiones",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("usuarios.usuario_id"), nullable=False),
        sa.Column("csrf_token", sa.String(64), nullable=False),
        sa.Column("expira", sa.TIMESTAMP(), nullable=False),
    )


def downgrade():
    op.drop_table("sesiones")
    op.drop_table("membresias")
    op.drop_table("usuarios")
