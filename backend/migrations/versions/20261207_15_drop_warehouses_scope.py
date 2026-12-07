"""Retira almacenes del alcance del piloto.

Revision ID: 20261207_15
Revises: 20261207_14
"""

import sqlalchemy as sa
from alembic import op

revision = "20261207_15"
down_revision = "20261207_14"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("venta_detalle") as batch_op:
        batch_op.drop_column("almacen_id")

    with op.batch_alter_table("operaciones_administrativas") as batch_op:
        batch_op.drop_column("almacen_id")

    with op.batch_alter_table("inventario_movimientos") as batch_op:
        batch_op.drop_column("almacen_id")

    op.drop_table("existencias_almacen")
    op.drop_table("almacenes")


def downgrade():
    op.create_table(
        "almacenes",
        sa.Column("almacen_id", sa.Integer(), primary_key=True),
        sa.Column(
            "negocio_id",
            sa.Integer(),
            sa.ForeignKey("negocios.negocio_id"),
            nullable=False,
        ),
        sa.Column("nombre", sa.String(length=120), nullable=False),
        sa.Column(
            "activo",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "creado_en",
            sa.TIMESTAMP(),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("negocio_id", "nombre", name="uq_almacenes_negocio_nombre"),
    )

    op.create_table(
        "existencias_almacen",
        sa.Column("existencia_id", sa.Integer(), primary_key=True),
        sa.Column(
            "almacen_id",
            sa.Integer(),
            sa.ForeignKey("almacenes.almacen_id"),
            nullable=False,
        ),
        sa.Column(
            "producto_id",
            sa.Integer(),
            sa.ForeignKey("productos.producto_id"),
            nullable=False,
        ),
        sa.Column("cantidad", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint(
            "almacen_id", "producto_id", name="uq_existencias_almacen_producto"
        ),
        sa.CheckConstraint("cantidad >= 0", name="ck_existencias_almacen_no_negativa"),
    )

    for tabla in ("inventario_movimientos", "operaciones_administrativas", "venta_detalle"):
        with op.batch_alter_table(tabla) as batch_op:
            batch_op.add_column(
                sa.Column(
                    "almacen_id",
                    sa.Integer(),
                    sa.ForeignKey("almacenes.almacen_id"),
                    nullable=True,
                )
            )
