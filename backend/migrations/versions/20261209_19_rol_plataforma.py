"""Separa el privilegio de plataforma de las membresías de negocio.

Revision ID: 20261209_19
Revises: 20261207_18

Antes, cualquier membresía ``superadministrador`` concedía acceso global y
``provision_business.py`` la creaba para cada dueño aprovisionado. Esta
migración agrega ``usuarios.es_admin_plataforma`` y decide quién lo recibe:

1. Si se define ``INTELISTOCK_PLATFORM_ADMINS`` (usernames separados por coma),
   **solo** esas cuentas lo reciben (deben existir; si ninguna existe, falla).
2. Si no, lo reciben las cuentas con membresía ``superadministrador`` **excepto**
   aquellas cuyas membresías de ese rol provienen solo de negocios creados con
   ``provision_business.py`` (evento ``provisionar_negocio``): ese rol era de
   negocio y no debía dar acceso global.
3. Si el criterio 2 dejara la plataforma sin administradores, se conserva el
   acceso de todas para no bloquearla.

Cada concesión y exclusión queda en ``eventos_auditoria``
(``migracion_admin_plataforma`` / ``migracion_admin_plataforma_excluido``) y
aparece como pendiente de revisión en la consola. Procedimiento obligatorio
tras migrar: ``python manage_platform_admins.py review`` y luego ``confirm`` o
``revoke`` por cuenta (docs/operations/PLATFORM_ADMIN_MIGRATION.md).

Finalmente las membresías ``superadministrador`` pasan a ``administrador`` y
los roles de negocio quedan restringidos a ``usuario``/``administrador``.

``downgrade`` es aproximado: devuelve ``superadministrador`` a las membresías
de administrador de cuentas con privilegio de plataforma.
"""

import json
import os
from datetime import datetime, timezone

import sqlalchemy as sa
from alembic import op

revision = "20261209_19"
down_revision = "20261207_18"
branch_labels = None
depends_on = None


def _seleccionar(conexion) -> tuple[set[int], set[int], str]:
    candidatos = {
        fila[0] for fila in conexion.execute(sa.text(
            "SELECT DISTINCT usuario_id FROM membresias WHERE rol = 'superadministrador'"
        ))
    }
    explicitos = [
        nombre.strip().lower()
        for nombre in os.getenv("INTELISTOCK_PLATFORM_ADMINS", "").split(",")
        if nombre.strip()
    ]
    if explicitos:
        elegidos = {
            fila[0] for fila in conexion.execute(
                sa.text("SELECT usuario_id FROM usuarios WHERE username IN :nombres")
                .bindparams(sa.bindparam("nombres", expanding=True)),
                {"nombres": explicitos},
            )
        }
        if not elegidos:
            raise RuntimeError(
                "INTELISTOCK_PLATFORM_ADMINS no coincide con ninguna cuenta existente"
            )
        return elegidos, candidatos - elegidos, "lista_explicita"

    aprovisionados = {
        fila[0] for fila in conexion.execute(sa.text(
            "SELECT DISTINCT negocio_id FROM eventos_auditoria "
            "WHERE accion = 'provisionar_negocio' AND negocio_id IS NOT NULL"
        ))
    }
    elegidos = set()
    for usuario_id in candidatos:
        negocios = {
            fila[0] for fila in conexion.execute(
                sa.text(
                    "SELECT negocio_id FROM membresias "
                    "WHERE usuario_id = :u AND rol = 'superadministrador'"
                ),
                {"u": usuario_id},
            )
        }
        if not negocios <= aprovisionados:
            elegidos.add(usuario_id)
    if candidatos and not elegidos:
        return candidatos, set(), "sin_alternativa_conserva_todos"
    return elegidos, candidatos - elegidos, "excluye_aprovisionados"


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
    conexion = op.get_bind()
    elegidos, excluidos, criterio = _seleccionar(conexion)
    ahora = datetime.now(timezone.utc).replace(tzinfo=None)
    for usuario_id in sorted(elegidos):
        conexion.execute(
            sa.text("UPDATE usuarios SET es_admin_plataforma = true WHERE usuario_id = :u"),
            {"u": usuario_id},
        )
    for accion, ids in (
        ("migracion_admin_plataforma", elegidos),
        ("migracion_admin_plataforma_excluido", excluidos),
    ):
        for usuario_id in sorted(ids):
            conexion.execute(
                sa.text(
                    "INSERT INTO eventos_auditoria "
                    "(fecha_hora, usuario_id, negocio_id, accion, recurso, recurso_id, detalle) "
                    "VALUES (:f, NULL, NULL, :a, 'usuario', :u, :d)"
                ),
                {
                    "f": ahora, "a": accion, "u": usuario_id,
                    "d": json.dumps({"criterio": criterio, "revision": "pendiente"}),
                },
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
