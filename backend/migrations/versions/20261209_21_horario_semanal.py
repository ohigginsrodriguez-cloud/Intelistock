"""Horario semanal persistente con vigencia.

Revision ID: 20261209_21
Revises: 20261209_20

Las fechas ya registradas en ``calendario_operativo`` se interpretan como
excepciones explícitas (eran estados de fechas concretas). No se crea ninguna
versión de horario a partir de ellas: inferir un horario habitual desde datos
históricos podría reescribir la verdad del negocio. Sin versión ni excepción,
una fecha queda «sin configurar».
"""

import sqlalchemy as sa
from alembic import op

revision = "20261209_21"
down_revision = "20261209_20"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "horarios_semanales",
        sa.Column("horario_id", sa.Integer(), primary_key=True),
        sa.Column(
            "negocio_id", sa.Integer(),
            sa.ForeignKey("negocios.negocio_id"), nullable=False,
        ),
        sa.Column("vigente_desde", sa.Date(), nullable=False),
        sa.Column(
            "creado_por", sa.Integer(),
            sa.ForeignKey("usuarios.usuario_id"), nullable=False,
        ),
        sa.Column("creado_en", sa.TIMESTAMP(), nullable=False),
        sa.UniqueConstraint(
            "negocio_id", "vigente_desde", name="uq_horarios_semanales_vigencia"
        ),
    )
    op.create_table(
        "horarios_semanales_dias",
        sa.Column(
            "horario_id", sa.Integer(),
            sa.ForeignKey("horarios_semanales.horario_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("dia_semana", sa.Integer(), primary_key=True),
        sa.Column("estado", sa.String(length=20), nullable=False),
        sa.Column("minutos_operativos", sa.Integer()),
        sa.CheckConstraint("dia_semana BETWEEN 1 AND 7", name="ck_horario_dia_semana"),
        sa.CheckConstraint(
            "estado IN ('abierto', 'cerrado', 'horario_reducido')",
            name="ck_horario_dia_estado",
        ),
        sa.CheckConstraint(
            "(estado = 'cerrado' AND minutos_operativos IS NULL) OR "
            "(estado <> 'cerrado' AND (minutos_operativos IS NULL OR "
            "minutos_operativos BETWEEN 1 AND 1440))",
            name="ck_horario_dia_minutos",
        ),
    )


def downgrade():
    op.drop_table("horarios_semanales_dias")
    op.drop_table("horarios_semanales")
