# Migración del privilegio de plataforma (20261209_19)

## Por qué existe

Antes, cualquier membresía de negocio con rol `superadministrador` concedía
acceso **global**: ver y suspender todos los negocios y emitir invitaciones.
`provision_business.py` creaba ese rol para cada dueño aprovisionado, y un
superadministrador de negocio podía asignarlo a otra cuenta desde su equipo.
Ahora el privilegio vive solo en `usuarios.es_admin_plataforma` y los roles de
negocio son `usuario` (operador) y `administrador`.

## Qué decide la migración

1. **Lista explícita (recomendado en producción).** Si existe
   `INTELISTOCK_PLATFORM_ADMINS="cuenta1,cuenta2"` al ejecutar
   `alembic upgrade`, solo esas cuentas reciben el privilegio. Si ninguna existe,
   la migración falla sin cambios.
2. **Sin lista.** Lo reciben las cuentas con membresía `superadministrador`,
   **excepto** las que solo la tenían en negocios creados con
   `provision_business.py` (evento `provisionar_negocio`).
3. **Sin alternativa.** Si el criterio 2 dejara la plataforma sin
   administradores, se conserva el acceso de todas para no bloquearla.

Todas las membresías `superadministrador` pasan a `administrador`: nadie pierde
acceso a sus negocios.

Cada concesión (`migracion_admin_plataforma`) y exclusión
(`migracion_admin_plataforma_excluido`) queda en la bitácora con el criterio y
`revision: pendiente`.

## Procedimiento obligatorio después de migrar

```bash
docker compose exec api python manage_platform_admins.py review
docker compose exec api python manage_platform_admins.py confirm --username persona
docker compose exec api python manage_platform_admins.py revoke  --username dueno.aprovisionado
docker compose exec api python manage_platform_admins.py grant   --username persona
```

- `review` lista cada decisión aún no revisada, con el estado actual.
- `confirm` registra que alguien revisó y acepta la situación de la cuenta.
- `grant`/`revoke` corrigen y también cierran la revisión.
- No se puede revocar al último administrador de plataforma.

Mientras haya decisiones pendientes, el resumen de la consola (`/admin`) lo
muestra con la lista de cuentas. El cambio de privilegios no tiene endpoint
HTTP a propósito: exige acceso al servidor.

## Reversión

`alembic downgrade 20261207_18` devuelve `superadministrador` a las membresías
de administrador de cuentas con privilegio de plataforma. Es aproximado: las
cuentas excluidas no recuperan su rol anterior, y volver a ese esquema reabre la
escalada de privilegios descrita arriba.
