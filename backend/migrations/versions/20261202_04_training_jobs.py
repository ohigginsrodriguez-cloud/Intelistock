"""Cola persistente de entrenamientos por negocio.

Revision ID: 20261202_04
Revises: 20261202_03
"""

import sqlalchemy as sa
from alembic import op

revision = "20261202_04"
down_revision = "20261202_03"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "trabajos_entrenamiento",
        sa.Column("trabajo_id", sa.Integer(), primary_key=True),
        sa.Column("negocio_id", sa.Integer(), sa.ForeignKey("negocios.negocio_id"), nullable=False),
        sa.Column("solicitado_por", sa.Integer(), sa.ForeignKey("usuarios.usuario_id"), nullable=False),
        sa.Column("estado", sa.String(20), nullable=False),
        sa.Column("solicitado_en", sa.TIMESTAMP(), nullable=False),
        sa.Column("iniciado_en", sa.TIMESTAMP()),
        sa.Column("terminado_en", sa.TIMESTAMP()),
        sa.Column("resultado", sa.JSON()),
        sa.Column("error", sa.String(500)),
        sa.CheckConstraint(
            "estado IN ('pendiente', 'ejecutando', 'completado', 'fallido')",
            name="ck_trabajos_entrenamiento_estado",
        ),
    )
    op.create_index(
        "uq_trabajos_entrenamiento_activo", "trabajos_entrenamiento",
        ["negocio_id"], unique=True,
        postgresql_where=sa.text("estado IN ('pendiente', 'ejecutando')"),
    )


def downgrade():
    op.drop_index("uq_trabajos_entrenamiento_activo", table_name="trabajos_entrenamiento")
    op.drop_table("trabajos_entrenamiento")
