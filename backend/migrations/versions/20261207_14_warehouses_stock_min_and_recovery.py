"""Almacenes, stock mínimo en productos y tokens de recuperación.

Revision ID: 20261207_14
Revises: 20261206_13
"""

import sqlalchemy as sa
from alembic import op

revision = "20261207_14"
down_revision = "20261206_13"
branch_labels = None
depends_on = None


def upgrade():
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
        sa.Column(
            "cantidad",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.UniqueConstraint(
            "almacen_id", "producto_id", name="uq_existencias_almacen_producto"
        ),
        sa.CheckConstraint("cantidad >= 0", name="ck_existencias_almacen_no_negativa"),
    )

    op.create_table(
        "tokens_recuperacion",
        sa.Column("token_hash", sa.String(length=64), primary_key=True),
        sa.Column(
            "usuario_id",
            sa.Integer(),
            sa.ForeignKey("usuarios.usuario_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("expira", sa.TIMESTAMP(), nullable=False),
        sa.Column("usado_en", sa.TIMESTAMP(), nullable=True),
        sa.Column(
            "creado_en",
            sa.TIMESTAMP(),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )

    op.add_column(
        "productos",
        sa.Column("stock_minimo", sa.Integer(), nullable=False, server_default="0"),
    )
    with op.batch_alter_table("productos") as batch_op:
        batch_op.create_check_constraint(
            "ck_productos_stock_minimo_no_negativo", "stock_minimo >= 0"
        )

    with op.batch_alter_table("inventario_movimientos") as batch_op:
        batch_op.add_column(
            sa.Column(
                "almacen_id",
                sa.Integer(),
                sa.ForeignKey("almacenes.almacen_id"),
                nullable=True,
            )
        )

    with op.batch_alter_table("operaciones_administrativas") as batch_op:
        batch_op.add_column(
            sa.Column(
                "almacen_id",
                sa.Integer(),
                sa.ForeignKey("almacenes.almacen_id"),
                nullable=True,
            )
        )

    with op.batch_alter_table("venta_detalle") as batch_op:
        batch_op.add_column(
            sa.Column(
                "almacen_id",
                sa.Integer(),
                sa.ForeignKey("almacenes.almacen_id"),
                nullable=True,
            )
        )

    # Backfill: crear almacén "Principal" por cada negocio existente y poblar existencias.
    bind = op.get_bind()
    negocios = bind.execute(sa.text("SELECT negocio_id FROM negocios")).fetchall()
    for (negocio_id,) in negocios:
        bind.execute(
            sa.text(
                "INSERT INTO almacenes (negocio_id, nombre, activo, creado_en) "
                "VALUES (:negocio_id, 'Principal', true, CURRENT_TIMESTAMP)"
            ),
            {"negocio_id": negocio_id},
        )
        almacen_id = bind.execute(
            sa.text(
                "SELECT almacen_id FROM almacenes "
                "WHERE negocio_id = :negocio_id AND nombre = 'Principal'"
            ),
            {"negocio_id": negocio_id},
        ).scalar()
        productos = bind.execute(
            sa.text(
                "SELECT producto_id, stock_actual FROM productos "
                "WHERE negocio_id = :negocio_id"
            ),
            {"negocio_id": negocio_id},
        ).fetchall()
        for producto_id, stock_actual in productos:
            bind.execute(
                sa.text(
                    "INSERT INTO existencias_almacen (almacen_id, producto_id, cantidad) "
                    "VALUES (:almacen_id, :producto_id, :cantidad)"
                ),
                {
                    "almacen_id": almacen_id,
                    "producto_id": producto_id,
                    "cantidad": max(0, int(stock_actual or 0)),
                },
            )


def downgrade():
    with op.batch_alter_table("venta_detalle") as batch_op:
        batch_op.drop_column("almacen_id")

    with op.batch_alter_table("operaciones_administrativas") as batch_op:
        batch_op.drop_column("almacen_id")

    with op.batch_alter_table("inventario_movimientos") as batch_op:
        batch_op.drop_column("almacen_id")

    with op.batch_alter_table("productos") as batch_op:
        batch_op.drop_constraint(
            "ck_productos_stock_minimo_no_negativo", type_="check"
        )
        batch_op.drop_column("stock_minimo")

    op.drop_table("tokens_recuperacion")
    op.drop_table("existencias_almacen")
    op.drop_table("almacenes")
