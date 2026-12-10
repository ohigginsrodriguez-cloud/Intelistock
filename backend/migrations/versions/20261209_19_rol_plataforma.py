"""Separa el privilegio de plataforma de las membresías de negocio.

Revision ID: 20261209_19
Revises: 20261207_18

Antes, cualquier membresía ``superadministrador`` concedía acceso global y
``provision_business.py`` la creaba para cada dueño aprovisionado. Esta
migración agrega ``usuarios.es_admin_plataforma`` y decide quién lo recibe
**cerrando ante cualquier duda** (nunca conserva privilegios dudosos para
evitar quedarse sin administradores):

1. ``INTELISTOCK_PLATFORM_ADMINS`` (usernames separados por coma): solo esas
   cuentas. Cada nombre debe existir; una lista parcialmente válida se rechaza
   completa y la migración falla sin cambios.
2. Sin lista y sin cuentas ``superadministrador``: instalación limpia, nadie
   recibe el privilegio (se concede después con el CLI).
3. Sin lista: se descartan las cuentas cuyo rol provenía solo de negocios
   aprovisionados (evento ``provisionar_negocio``).
   - Si queda **exactamente una** cuenta, es inequívoca (la cuenta inicial) y
     recibe el privilegio.
   - Si no queda ninguna, nadie lo recibe (cerrado).
   - Si quedan varias, la propiedad es ambigua: la migración **falla** y pide
     la lista explícita.

Cada concesión y exclusión queda en ``eventos_auditoria`` como pendiente de
revisión. Recuperación y alta posterior: ``manage_platform_admins.py grant``
desde el servidor (docs/operations/PLATFORM_ADMIN_MIGRATION.md).

Las membresías ``superadministrador`` pasan a ``administrador`` y los roles de
negocio quedan restringidos a ``usuario``/``administrador``.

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


class SeleccionAmbiguaError(RuntimeError):
    """No es posible decidir sin una lista explícita de administradores."""


def _seleccionar(conexion) -> tuple[set[int], set[int], str]:
    candidatos = {
        fila[0] for fila in conexion.execute(sa.text(
            "SELECT DISTINCT usuario_id FROM membresias WHERE rol = 'superadministrador'"
        ))
    }
    crudo = os.getenv("INTELISTOCK_PLATFORM_ADMINS", "")
    explicitos = sorted({nombre.strip().lower() for nombre in crudo.split(",") if nombre.strip()})
    if crudo.strip() and not explicitos:
        raise SeleccionAmbiguaError("INTELISTOCK_PLATFORM_ADMINS está definida pero vacía")
    if explicitos:
        encontrados = dict(
            conexion.execute(
                sa.text(
                    "SELECT username, usuario_id FROM usuarios "
                    "WHERE username IN :nombres AND activo"
                ).bindparams(sa.bindparam("nombres", expanding=True)),
                {"nombres": explicitos},
            ).all()
        )
        faltantes = [nombre for nombre in explicitos if nombre not in encontrados]
        if faltantes:
            raise SeleccionAmbiguaError(
                "INTELISTOCK_PLATFORM_ADMINS incluye cuentas inexistentes o inactivas: "
                + ", ".join(faltantes)
                + ". Corrige la lista completa; no se aplica una lista parcial."
            )
        elegidos = set(encontrados.values())
        return elegidos, candidatos - elegidos, "lista_explicita"

    if not candidatos:
        return set(), set(), "instalacion_sin_administradores"

    aprovisionados = {
        fila[0] for fila in conexion.execute(sa.text(
            "SELECT DISTINCT negocio_id FROM eventos_auditoria "
            "WHERE accion = 'provisionar_negocio' AND negocio_id IS NOT NULL"
        ))
    }
    restantes = set()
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
            restantes.add(usuario_id)
    if len(restantes) > 1:
        nombres = ", ".join(sorted(
            fila[0] for fila in conexion.execute(
                sa.text("SELECT username FROM usuarios WHERE usuario_id IN :ids")
                .bindparams(sa.bindparam("ids", expanding=True)),
                {"ids": sorted(restantes)},
            )
        ))
        raise SeleccionAmbiguaError(
            f"Varias cuentas podrían administrar la plataforma ({nombres}). "
            "Define INTELISTOCK_PLATFORM_ADMINS con las cuentas autorizadas y vuelve a migrar."
        )
    if restantes:
        return restantes, candidatos - restantes, "cuenta_inicial_unica"
    return set(), candidatos, "solo_aprovisionados_ninguno_concedido"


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
