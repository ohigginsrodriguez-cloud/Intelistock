"""Persistencia y contratos base del piloto de inventario.

Revision ID: 20261206_13
Revises: 20261204_12
"""

import sqlalchemy as sa
from alembic import op

revision = "20261206_13"
down_revision = "20261204_12"
branch_labels = None
depends_on = None


def _crear_check_legacy(nombre: str, condicion: str) -> None:
    """Exige la regla en escrituras nuevas sin reescribir filas históricas."""
    if op.get_bind().dialect.name == "postgresql":
        op.execute(sa.text(
            f"ALTER TABLE inventario_movimientos "
            f"ADD CONSTRAINT {nombre} CHECK ({condicion}) NOT VALID"
        ))
    else:
        with op.batch_alter_table("inventario_movimientos") as batch_op:
            batch_op.create_check_constraint(nombre, condicion)


def upgrade():
    op.add_column(
        "productos",
        sa.Column("activo", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.add_column("productos", sa.Column("dado_baja_en", sa.TIMESTAMP()))
    op.add_column(
        "productos",
        sa.Column(
            "dado_baja_por",
            sa.Integer(),
            sa.ForeignKey("usuarios.usuario_id"),
        ),
    )
    op.add_column("productos", sa.Column("motivo_baja", sa.String(500)))
    op.create_check_constraint(
        "ck_productos_stock_no_negativo",
        "productos",
        "stock_actual >= 0",
    )
    op.create_check_constraint(
        "ck_productos_estado_baja",
        "productos",
        "("
        "activo AND dado_baja_en IS NULL AND dado_baja_por IS NULL "
        "AND motivo_baja IS NULL"
        ") OR ("
        "NOT activo AND dado_baja_en IS NOT NULL AND dado_baja_por IS NOT NULL "
        "AND motivo_baja IS NOT NULL AND length(trim(motivo_baja)) > 0"
        ")",
    )

    op.add_column("ventas", sa.Column("tipo_venta", sa.String(20)))
    op.add_column(
        "ventas",
        sa.Column(
            "estado",
            sa.String(20),
            nullable=False,
            server_default="vigente",
        ),
    )
    op.add_column("ventas", sa.Column("anulada_en", sa.TIMESTAMP()))
    op.add_column(
        "ventas",
        sa.Column(
            "anulada_por",
            sa.Integer(),
            sa.ForeignKey("usuarios.usuario_id"),
        ),
    )
    op.add_column("ventas", sa.Column("motivo_anulacion", sa.String(500)))
    op.execute(sa.text("""
        UPDATE ventas
        SET tipo_venta = CASE
            WHEN EXISTS (
                SELECT 1
                FROM inventario_movimientos movimiento
                WHERE movimiento.referencia_venta_id = ventas.venta_id
            ) THEN 'actual'
            ELSE 'historica'
        END
    """))
    op.alter_column(
        "ventas",
        "tipo_venta",
        nullable=False,
        server_default="actual",
    )
    op.create_check_constraint(
        "ck_ventas_tipo_venta",
        "ventas",
        "tipo_venta IN ('actual', 'historica')",
    )
    op.create_check_constraint(
        "ck_ventas_estado",
        "ventas",
        "estado IN ('vigente', 'anulada')",
    )
    op.create_check_constraint(
        "ck_ventas_estado_anulacion",
        "ventas",
        "("
        "estado = 'vigente' AND anulada_en IS NULL AND anulada_por IS NULL "
        "AND motivo_anulacion IS NULL"
        ") OR ("
        "estado = 'anulada' AND tipo_venta = 'actual' "
        "AND anulada_en IS NOT NULL "
        "AND anulada_por IS NOT NULL AND motivo_anulacion IS NOT NULL "
        "AND length(trim(motivo_anulacion)) > 0"
        ")",
    )

    op.create_table(
        "operaciones_administrativas",
        sa.Column("operacion_id", sa.Integer(), primary_key=True),
        sa.Column(
            "negocio_id",
            sa.Integer(),
            sa.ForeignKey("negocios.negocio_id"),
            nullable=False,
        ),
        sa.Column("tipo", sa.String(30), nullable=False),
        sa.Column("idempotency_key", sa.String(36), nullable=False),
        sa.Column("solicitud_sha256", sa.String(64), nullable=False),
        sa.Column("motivo", sa.String(500), nullable=False),
        sa.Column(
            "usuario_id",
            sa.Integer(),
            sa.ForeignKey("usuarios.usuario_id"),
            nullable=False,
        ),
        sa.Column("fecha_hora", sa.TIMESTAMP(), nullable=False),
        sa.Column(
            "producto_id",
            sa.Integer(),
            sa.ForeignKey("productos.producto_id"),
        ),
        sa.Column(
            "venta_id",
            sa.Integer(),
            sa.ForeignKey("ventas.venta_id"),
        ),
        sa.UniqueConstraint(
            "negocio_id",
            "idempotency_key",
            name="uq_operaciones_administrativas_negocio_clave",
        ),
        sa.CheckConstraint(
            "tipo IN ('entrada', 'ajuste', 'anulacion_venta', 'baja_producto')",
            name="ck_operaciones_administrativas_tipo",
        ),
        sa.CheckConstraint(
            "length(idempotency_key) = 36",
            name="ck_operaciones_administrativas_clave",
        ),
        sa.CheckConstraint(
            "length(solicitud_sha256) = 64",
            name="ck_operaciones_administrativas_hash",
        ),
        sa.CheckConstraint(
            "length(trim(motivo)) > 0",
            name="ck_operaciones_administrativas_motivo",
        ),
        sa.CheckConstraint(
            "("
            "tipo = 'anulacion_venta' AND venta_id IS NOT NULL "
            "AND producto_id IS NULL"
            ") OR ("
            "tipo IN ('entrada', 'ajuste', 'baja_producto') "
            "AND producto_id IS NOT NULL AND venta_id IS NULL"
            ")",
            name="ck_operaciones_administrativas_referencia",
        ),
    )

    op.add_column(
        "inventario_movimientos",
        sa.Column(
            "operacion_id",
            sa.Integer(),
            sa.ForeignKey("operaciones_administrativas.operacion_id"),
        ),
    )
    op.add_column(
        "inventario_movimientos",
        sa.Column("saldo_anterior", sa.Integer()),
    )
    op.add_column(
        "inventario_movimientos",
        sa.Column("saldo_resultante", sa.Integer()),
    )
    _crear_check_legacy(
        "ck_inventario_movimientos_tipo",
        "tipo_movimiento IN ('entrada', 'salida', 'ajuste', 'reversion_venta')",
    )
    _crear_check_legacy(
        "ck_inventario_movimientos_cantidad_positiva",
        "cantidad > 0",
    )
    _crear_check_legacy(
        "ck_inventario_movimientos_saldos",
        "("
        "saldo_anterior IS NULL AND saldo_resultante IS NULL"
        ") OR ("
        "saldo_anterior IS NOT NULL AND saldo_resultante IS NOT NULL "
        "AND saldo_anterior >= 0 AND saldo_resultante >= 0"
        ")",
    )


def downgrade():
    op.drop_constraint(
        "ck_inventario_movimientos_saldos",
        "inventario_movimientos",
        type_="check",
    )
    op.drop_constraint(
        "ck_inventario_movimientos_cantidad_positiva",
        "inventario_movimientos",
        type_="check",
    )
    op.drop_constraint(
        "ck_inventario_movimientos_tipo",
        "inventario_movimientos",
        type_="check",
    )
    op.drop_column("inventario_movimientos", "saldo_resultante")
    op.drop_column("inventario_movimientos", "saldo_anterior")
    op.drop_column("inventario_movimientos", "operacion_id")
    op.drop_table("operaciones_administrativas")

    op.drop_constraint("ck_ventas_estado_anulacion", "ventas", type_="check")
    op.drop_constraint("ck_ventas_estado", "ventas", type_="check")
    op.drop_constraint("ck_ventas_tipo_venta", "ventas", type_="check")
    op.drop_column("ventas", "motivo_anulacion")
    op.drop_column("ventas", "anulada_por")
    op.drop_column("ventas", "anulada_en")
    op.drop_column("ventas", "estado")
    op.drop_column("ventas", "tipo_venta")

    op.drop_constraint("ck_productos_estado_baja", "productos", type_="check")
    op.drop_constraint("ck_productos_stock_no_negativo", "productos", type_="check")
    op.drop_column("productos", "motivo_baja")
    op.drop_column("productos", "dado_baja_por")
    op.drop_column("productos", "dado_baja_en")
    op.drop_column("productos", "activo")
