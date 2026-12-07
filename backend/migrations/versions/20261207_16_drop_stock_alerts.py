"""Retira umbrales de stock no aprobados del piloto.

Revision ID: 20261207_16
Revises: 20261207_15
"""

import sqlalchemy as sa
from alembic import op

revision = "20261207_16"
down_revision = "20261207_15"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("productos") as batch_op:
        batch_op.drop_constraint(
            "ck_productos_stock_minimo_no_negativo", type_="check"
        )
        batch_op.drop_column("stock_minimo")


def downgrade():
    # Los umbrales descartados no pueden recuperarse; se restauran en cero.
    with op.batch_alter_table("productos") as batch_op:
        batch_op.add_column(
            sa.Column("stock_minimo", sa.Integer(), nullable=False, server_default="0")
        )
        batch_op.create_check_constraint(
            "ck_productos_stock_minimo_no_negativo", "stock_minimo >= 0"
        )
