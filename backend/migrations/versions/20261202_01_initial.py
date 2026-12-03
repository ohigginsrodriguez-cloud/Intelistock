"""Esquema inicial del prototipo PostgreSQL.

Revision ID: 20261202_01
Revises:
"""

from alembic import op
import sqlalchemy as sa

revision = "20261202_01"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "negocios",
        sa.Column("negocio_id", sa.Integer(), primary_key=True),
        sa.Column("nombre", sa.String(150), nullable=False),
        sa.Column("rfc", sa.String(20), nullable=True, unique=True),
        sa.Column("fecha_registro", sa.TIMESTAMP(), nullable=True),
        sa.Column("estado", sa.String(20), nullable=False),
    )
    op.create_table(
        "categorias",
        sa.Column("categoria_id", sa.Integer(), primary_key=True),
        sa.Column("nombre", sa.String(100), nullable=False, unique=True),
    )
    op.create_table(
        "productos",
        sa.Column("producto_id", sa.Integer(), primary_key=True),
        sa.Column("negocio_id", sa.Integer(), sa.ForeignKey("negocios.negocio_id")),
        sa.Column("categoria_id", sa.Integer(), sa.ForeignKey("categorias.categoria_id")),
        sa.Column("nombre", sa.String(150), nullable=False),
        sa.Column("precio_unitario", sa.Numeric(10, 2), nullable=False),
        sa.Column("stock_actual", sa.Integer(), nullable=False),
    )
    op.create_table(
        "ventas",
        sa.Column("venta_id", sa.Integer(), primary_key=True),
        sa.Column("negocio_id", sa.Integer(), sa.ForeignKey("negocios.negocio_id")),
        sa.Column("fecha_hora", sa.TIMESTAMP()),
        sa.Column("total", sa.Numeric(12, 2)),
    )
    op.create_table(
        "venta_detalle",
        sa.Column("venta_detalle_id", sa.Integer(), primary_key=True),
        sa.Column("venta_id", sa.Integer(), sa.ForeignKey("ventas.venta_id")),
        sa.Column("producto_id", sa.Integer(), sa.ForeignKey("productos.producto_id")),
        sa.Column("cantidad", sa.Integer(), nullable=False),
        sa.Column("precio_unitario_venta", sa.Numeric(10, 2), nullable=False),
    )
    op.create_table(
        "inventario_movimientos",
        sa.Column("movimiento_id", sa.Integer(), primary_key=True),
        sa.Column("producto_id", sa.Integer(), sa.ForeignKey("productos.producto_id")),
        sa.Column("tipo_movimiento", sa.String(20), nullable=False),
        sa.Column("cantidad", sa.Integer(), nullable=False),
        sa.Column("fecha_hora", sa.TIMESTAMP()),
        sa.Column("referencia_venta_id", sa.Integer(), sa.ForeignKey("ventas.venta_id")),
    )


def downgrade():
    op.drop_table("inventario_movimientos")
    op.drop_table("venta_detalle")
    op.drop_table("ventas")
    op.drop_table("productos")
    op.drop_table("categorias")
    op.drop_table("negocios")
