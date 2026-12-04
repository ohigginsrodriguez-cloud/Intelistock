"""Unicidad de nombre de producto por negocio.

Revision ID: 20261203_09
Revises: 20261203_08
"""

from alembic import op
import sqlalchemy as sa


revision = "20261203_09"
down_revision = "20261203_08"
branch_labels = None
depends_on = None


def upgrade():
    duplicados = op.get_bind().execute(sa.text("""
        SELECT negocio_id, nombre, COUNT(*) AS cantidad
        FROM productos
        WHERE negocio_id IS NOT NULL
        GROUP BY negocio_id, nombre
        HAVING COUNT(*) > 1
        ORDER BY negocio_id, nombre
    """)).fetchall()
    if duplicados:
        muestra = ", ".join(
            f"(negocio_id={fila[0]}, nombre={fila[1]!r}, cantidad={fila[2]})"
            for fila in duplicados[:10]
        )
        raise RuntimeError(
            "No se puede crear uq_productos_negocio_nombre: existen "
            f"{len(duplicados)} nombres de producto duplicados por negocio. "
            f"Ejemplos: {muestra}. Los datos no fueron modificados."
        )
    with op.batch_alter_table("productos") as batch_op:
        batch_op.create_unique_constraint(
            "uq_productos_negocio_nombre",
            ["negocio_id", "nombre"],
        )


def downgrade():
    with op.batch_alter_table("productos") as batch_op:
        batch_op.drop_constraint("uq_productos_negocio_nombre", type_="unique")
