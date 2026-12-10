# Migración del privilegio de plataforma (20261209_19)

## Por qué existe

Antes, cualquier membresía de negocio con rol `superadministrador` concedía
acceso **global** (ver y suspender todos los negocios, emitir invitaciones).
`provision_business.py` creaba ese rol para cada dueño aprovisionado, y un
superadministrador de negocio podía asignarlo a otra cuenta. Ahora el privilegio
vive solo en `usuarios.es_admin_plataforma`; los roles de negocio son `usuario`
(operador) y `administrador`.

## Regla: cerrar ante la duda

La migración nunca conserva un privilegio dudoso para evitar quedarse sin
administradores. Recuperar el acceso es una operación explícita en el servidor.

| Situación | Resultado |
| --- | --- |
| `INTELISTOCK_PLATFORM_ADMINS` definida y todas las cuentas existen y están activas | Solo esas cuentas reciben el privilegio |
| La lista incluye una cuenta inexistente o inactiva, o está vacía | **Falla sin cambios** (la migración es transaccional) |
| Sin lista y sin cuentas `superadministrador` (instalación limpia) | Nadie lo recibe |
| Sin lista; tras descartar dueños de negocios aprovisionados queda **una** cuenta | Esa cuenta (la cuenta inicial) lo recibe |
| Sin lista; no queda ninguna | Nadie lo recibe (usa el CLI para concederlo) |
| Sin lista; quedan **varias** | **Falla sin cambios** y pide la lista explícita |

Todas las membresías `superadministrador` pasan a `administrador`: nadie pierde
acceso a sus negocios. Cada concesión (`migracion_admin_plataforma`) y exclusión
(`migracion_admin_plataforma_excluido`) queda en la bitácora como pendiente de
revisión, con el criterio aplicado.

## Antes de migrar (producción)

```bash
# Respaldo (docs/operacion_postgres.md)
BACKUP_PASSPHRASE_FILE=/ruta/segura ./scripts/backup_postgres.sh
# Lista explícita recomendada
INTELISTOCK_PLATFORM_ADMINS="persona.responsable" docker compose run --rm -e INTELISTOCK_PLATFORM_ADMINS migrate alembic upgrade head
```

## Después de migrar

```bash
docker compose exec api python manage_platform_admins.py list
docker compose exec api python manage_platform_admins.py review
docker compose exec api python manage_platform_admins.py confirm --username persona
docker compose exec api python manage_platform_admins.py revoke  --username otra
```

Mientras haya decisiones sin revisar, el resumen de la consola las muestra.

## Recuperación y alta de administradores

Si no hay ningún administrador de plataforma (instalación limpia, migración
cerrada o pérdida de la cuenta), quien tenga acceso al servidor concede el
privilegio a una cuenta existente:

```bash
docker compose exec api python manage_platform_admins.py grant --username persona
```

No existe endpoint HTTP para conceder o revocar: exige acceso al servidor y queda
auditado (`conceder_admin_plataforma`, `revocar_admin_plataforma`). Una
instalación nueva puede usar además `bootstrap_admin.py`, que crea la primera
cuenta con el privilegio.

**Revocación inmediata**: el privilegio se lee de la base en cada solicitud; una
cuenta revocada pierde acceso a `/plataforma/*` con su sesión ya abierta
(prueba `test_admin_de_plataforma_revocado_pierde_acceso_con_su_sesion_abierta`).
El CLI impide revocar al último administrador: concede primero a otra cuenta.

## Historial de esta revisión

La revisión 19 nunca se publicó fuera de la rama `refactor/product-architecture-ux`
ni se aplicó a una base persistente (solo a bases de prueba desechables), por lo
que su lógica se corrigió en sitio en lugar de agregar una migración correctiva.
La versión previa conservaba a todos los candidatos si el filtro no dejaba
ninguno; esa rama se eliminó.

## Reversión

`alembic downgrade 20261207_18` devuelve `superadministrador` a las membresías de
administrador de cuentas con privilegio de plataforma. Es aproximado y reabre la
escalada descrita arriba; úsalo solo con backup.
