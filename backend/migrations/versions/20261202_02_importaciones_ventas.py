"""Registra archivos de ventas importados por negocio.

Revision ID: 20261202_02
Revises: 20261202_01
"""

from alembic import op
import sqlalchemy as sa

revision = "20261202_02"
down_revision = "20261202_01"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "importaciones_ventas",
        sa.Column("importacion_id", sa.Integer(), primary_key=True),
        sa.Column("negocio_id", sa.Integer(), sa.ForeignKey("negocios.negocio_id"), nullable=False),
        sa.Column("archivo_sha256", sa.String(64), nullable=False),
        sa.Column("filas_procesadas", sa.Integer(), nullable=False),
        sa.Column("filas_insertadas", sa.Integer(), nullable=False),
        sa.Column("filas_omitidas", sa.Integer(), nullable=False),
        sa.UniqueConstraint("negocio_id", "archivo_sha256", name="uq_importaciones_ventas_archivo"),
    )


def downgrade():
    op.drop_table("importaciones_ventas")
