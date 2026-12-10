"""Origen y autor de ventas, SKU, historial de importaciones e invitaciones.

Revision ID: 20261209_20
Revises: 20261209_19

``ventas.origen`` distingue tickets reales de agregados diarios importados:

- ``caja``: venta actual registrada con clave idempotente (ticket real).
- ``legado``: venta ``actual`` sin clave idempotente (anterior a la
  idempotencia o creada por la semilla demo); no se usa para métricas de
  ticket porque no se puede saber si representa un ticket o un agregado.
- ``captura_manual``: ticket histórico transcrito con clave idempotente.
- ``importacion``: venta histórica de un archivo; agrupa todas las filas de
  una fecha y **no** es un ticket.

``ventas.registrada_por`` se completa desde la bitácora cuando existe el
evento correspondiente; en otro caso queda nulo (no se inventa autor).
"""

import sqlalchemy as sa
from alembic import op

revision = "20261209_20"
down_revision = "20261209_19"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("importaciones_ventas") as batch_op:
        batch_op.add_column(sa.Column("nombre_archivo", sa.String(length=255)))
        batch_op.add_column(sa.Column(
            "importada_por", sa.Integer(),
            sa.ForeignKey("usuarios.usuario_id", name="fk_importaciones_usuario"),
        ))
        batch_op.add_column(sa.Column("importada_en", sa.TIMESTAMP()))

    with op.batch_alter_table("ventas") as batch_op:
        batch_op.add_column(sa.Column(
            "origen", sa.String(length=20), nullable=False, server_default="legado",
        ))
        batch_op.add_column(sa.Column(
            "registrada_por", sa.Integer(),
            sa.ForeignKey("usuarios.usuario_id", name="fk_ventas_registrada_por"),
        ))
        batch_op.add_column(sa.Column(
            "importacion_id", sa.Integer(),
            sa.ForeignKey(
                "importaciones_ventas.importacion_id", name="fk_ventas_importacion"
            ),
        ))
    op.execute("""
        UPDATE ventas SET origen = CASE
            WHEN tipo_venta = 'actual' AND idempotency_key IS NOT NULL THEN 'caja'
            WHEN tipo_venta = 'actual' THEN 'legado'
            WHEN idempotency_key IS NOT NULL THEN 'captura_manual'
            ELSE 'importacion'
        END
    """)
    op.execute("""
        UPDATE ventas SET registrada_por = (
            SELECT e.usuario_id FROM eventos_auditoria e
            WHERE e.recurso = 'venta' AND e.recurso_id = ventas.venta_id
              AND e.negocio_id = ventas.negocio_id
              AND e.accion IN ('registrar_venta', 'registrar_venta_historica_manual')
            ORDER BY e.evento_id LIMIT 1
        )
    """)
    with op.batch_alter_table("ventas") as batch_op:
        batch_op.create_check_constraint(
            "ck_ventas_origen",
            "(tipo_venta = 'actual' AND origen IN ('caja', 'legado')) OR "
            "(tipo_venta = 'historica' AND origen IN ('captura_manual', 'importacion'))",
        )
        batch_op.create_index(
            "ix_ventas_negocio_fecha", ["negocio_id", "fecha_hora"]
        )

    with op.batch_alter_table("productos") as batch_op:
        batch_op.add_column(sa.Column("sku", sa.String(length=64)))
    op.create_index(
        "uq_productos_negocio_sku", "productos", ["negocio_id", "sku"],
        unique=True, postgresql_where=sa.text("sku IS NOT NULL"),
        sqlite_where=sa.text("sku IS NOT NULL"),
    )

    with op.batch_alter_table("invitaciones_registro") as batch_op:
        batch_op.add_column(sa.Column("revocada_en", sa.TIMESTAMP()))
        batch_op.add_column(sa.Column(
            "revocada_por", sa.Integer(),
            sa.ForeignKey("usuarios.usuario_id", name="fk_invitaciones_revocada_por"),
        ))

    with op.batch_alter_table("sesiones") as batch_op:
        batch_op.add_column(sa.Column("creada_en", sa.TIMESTAMP()))


def downgrade():
    with op.batch_alter_table("sesiones") as batch_op:
        batch_op.drop_column("creada_en")
    with op.batch_alter_table("invitaciones_registro") as batch_op:
        batch_op.drop_constraint("fk_invitaciones_revocada_por", type_="foreignkey")
        batch_op.drop_column("revocada_por")
        batch_op.drop_column("revocada_en")
    op.drop_index("uq_productos_negocio_sku", table_name="productos")
    with op.batch_alter_table("productos") as batch_op:
        batch_op.drop_column("sku")
    with op.batch_alter_table("ventas") as batch_op:
        batch_op.drop_index("ix_ventas_negocio_fecha")
        batch_op.drop_constraint("ck_ventas_origen", type_="check")
        batch_op.drop_constraint("fk_ventas_importacion", type_="foreignkey")
        batch_op.drop_constraint("fk_ventas_registrada_por", type_="foreignkey")
        batch_op.drop_column("importacion_id")
        batch_op.drop_column("registrada_por")
        batch_op.drop_column("origen")
    with op.batch_alter_table("importaciones_ventas") as batch_op:
        batch_op.drop_constraint("fk_importaciones_usuario", type_="foreignkey")
        batch_op.drop_column("importada_en")
        batch_op.drop_column("importada_por")
        batch_op.drop_column("nombre_archivo")
