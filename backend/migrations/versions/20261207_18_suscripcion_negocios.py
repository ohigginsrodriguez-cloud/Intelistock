"""Suscripción y vigencia de negocios gestionadas por superadministración.

Revision ID: 20261207_18
Revises: 20261207_17
"""

import sqlalchemy as sa
from alembic import op

revision = "20261207_18"
down_revision = "20261207_17"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("negocios") as batch_op:
        batch_op.add_column(
            sa.Column(
                "estado_suscripcion",
                sa.String(length=20),
                nullable=False,
                server_default="activo",
            )
        )
        batch_op.add_column(sa.Column("suscripcion_vence_el", sa.Date()))
        batch_op.create_check_constraint(
            "ck_negocios_estado_suscripcion",
            "estado_suscripcion IN ('activo', 'suspendido')",
        )


def downgrade():
    with op.batch_alter_table("negocios") as batch_op:
        batch_op.drop_constraint(
            "ck_negocios_estado_suscripcion", type_="check"
        )
        batch_op.drop_column("suscripcion_vence_el")
        batch_op.drop_column("estado_suscripcion")
