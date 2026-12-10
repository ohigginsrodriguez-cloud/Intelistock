"""Separa el privilegio de plataforma de las membresías de negocio.

Revision ID: 20261209_19
Revises: 20261207_18

Antes, cualquier membresía ``superadministrador`` concedía acceso global de
plataforma, y ``provision_business.py`` la creaba para cada dueño. Esta
migración:

1. Agrega ``usuarios.es_admin_plataforma``.
2. Conserva el acceso **efectivo** existente: toda cuenta con alguna membresía
   ``superadministrador`` recibe el privilegio. No se amplía el acceso de
   nadie; un operador debe revisar la lista con
   ``python manage_platform_admins.py list`` y revocar a quien no corresponda.
3. Convierte esas membresías en ``administrador`` y restringe los roles de
   negocio a ``usuario`` y ``administrador``.

``downgrade`` es aproximado: devuelve ``superadministrador`` a las membresías
de administrador de cuentas con privilegio de plataforma.
"""

import sqlalchemy as sa
from alembic import op

revision = "20261209_19"
down_revision = "20261207_18"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("usuarios") as batch_op:
        batch_op.add_column(
            sa.Column(
                "es_admin_plataforma",
                sa.Boolean(),
                nullable=False,
                server_default=sa.text("false"),
            )
        )
    op.execute(
        "UPDATE usuarios SET es_admin_plataforma = true WHERE usuario_id IN ("
        "SELECT usuario_id FROM membresias WHERE rol = 'superadministrador')"
    )
    with op.batch_alter_table("membresias") as batch_op:
        batch_op.drop_constraint("ck_membresias_rol", type_="check")
    op.execute(
        "UPDATE membresias SET rol = 'administrador' "
        "WHERE rol = 'superadministrador'"
    )
    with op.batch_alter_table("membresias") as batch_op:
        batch_op.create_check_constraint(
            "ck_membresias_rol", "rol IN ('usuario', 'administrador')"
        )


def downgrade():
    with op.batch_alter_table("membresias") as batch_op:
        batch_op.drop_constraint("ck_membresias_rol", type_="check")
        batch_op.create_check_constraint(
            "ck_membresias_rol",
            "rol IN ('usuario', 'administrador', 'superadministrador')",
        )
    op.execute(
        "UPDATE membresias SET rol = 'superadministrador' "
        "WHERE rol = 'administrador' AND usuario_id IN ("
        "SELECT usuario_id FROM usuarios WHERE es_admin_plataforma)"
    )
    with op.batch_alter_table("usuarios") as batch_op:
        batch_op.drop_column("es_admin_plataforma")
