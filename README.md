# IntelliStock

Aplicación de ventas, inventario y estimación de ventas para pequeños negocios:
React + TypeScript, FastAPI, PostgreSQL y un worker de predicción. Orientada a un
**piloto administrado de 1–3 negocios**; no está declarada lista para producción
(ver «Antes de producción»).

## Qué hace

- **Ventas**: tickets de varios productos que descuentan existencias de forma
  atómica e idempotente; historial filtrable y exportable; detalle, impresión y
  anulación auditada; captura histórica de días pasados.
- **Inventario**: catálogo con SKU, entradas, ajustes con motivo, bajas lógicas y
  movimientos con responsable.
- **Importaciones**: CSV/XLSX con validación previa, conciliación por SKU o
  nombre, historial y calidad de datos.
- **Configuración**: datos del negocio, equipo y permisos, horario semanal y
  calendario de excepciones.
- **Predicciones**: ventas estimadas por producto con métodos seleccionados por
  backtest. Son referencias, no órdenes de compra.
- **Consola de plataforma** (`/admin`): negocios, suscripciones, invitaciones,
  trabajos de predicción y auditoría, separada de los negocios.
- **Cuenta personal**: perfil, contraseña, sesiones y tema, sin depender de un
  negocio.

## Inicio rápido con Docker

```bash
cp .env.example .env
docker compose up --build
```

Web en <http://localhost:5173>, API en <http://localhost:8000/docs>. Primera
cuenta (administración de plataforma + administradora de su negocio):

```bash
docker compose exec api python bootstrap_admin.py --nombre-negocio "Mi negocio"
```

Dar de alta otro negocio desde el servidor (su dueño es administrador de ese
negocio, sin acceso de plataforma):

```bash
docker compose exec api python provision_business.py --nombre-negocio "Otro negocio" --username propietario
```

También se pueden invitar negocios desde la consola (`/admin/invitaciones`).
Demo en un negocio nuevo sin ventas: `docker compose exec api python seed_demo.py --negocio-id 1`
o `DEMO_PASSWORD='12+ caracteres' ./scripts/prepare_demo.sh`.

Detener sin borrar datos: `docker compose down` (**no** uses `down -v`).

## Comandos de operación

| Tarea | Comando |
| --- | --- |
| Migraciones | `docker compose run --rm migrate alembic upgrade head` |
| Worker de predicción | servicio `worker` (`python worker.py`) |
| Restablecer contraseña | `docker compose exec api python reset_password.py --username persona` |
| Revisar acceso de plataforma | `docker compose exec api python manage_platform_admins.py review` |
| Backup cifrado (base + modelos) | `BACKUP_PASSPHRASE_FILE=… ./scripts/backup_postgres.sh` |
| Verificar un backup | `BACKUP_PASSPHRASE_FILE=… ./scripts/restore_postgres_test.sh <archivo.tar.gpg>` |

**Al actualizar desde una versión anterior** se aplica la migración
`20261209_19`, que separa el acceso de plataforma de los roles de negocio.
Sigue el procedimiento de [PLATFORM_ADMIN_MIGRATION.md](docs/operations/PLATFORM_ADMIN_MIGRATION.md).

## Desarrollo y pruebas

Ver [docs/operations/DEVELOPMENT.md](docs/operations/DEVELOPMENT.md). Resumen:

```bash
cd backend && pip install -r requirements-dev.txt && alembic upgrade head && pytest -q
cd frontend && npm ci && npm run typecheck && npm run lint && npm run test && npm run build
```

## Documentación

| Tema | Documento |
| --- | --- |
| Arquitectura y decisiones | [docs/architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md), [ADR](docs/architecture/ADR/README.md) |
| Reglas de negocio y permisos | [BUSINESS_RULES.md](docs/product/BUSINESS_RULES.md), [PERMISSIONS.md](docs/product/PERMISSIONS.md) |
| Diseño y experiencia | [DESIGN_SYSTEM.md](docs/design/DESIGN_SYSTEM.md), [UX_GUIDELINES.md](docs/design/UX_GUIDELINES.md), [INFORMATION_ARCHITECTURE.md](docs/design/INFORMATION_ARCHITECTURE.md), [ACCESSIBILITY.md](docs/design/ACCESSIBILITY.md) |
| Predicción | [FORECASTING.md](docs/ml/FORECASTING.md), [EVALUATION.md](docs/ml/EVALUATION.md) |
| Operación | [despliegue](docs/despliegue_produccion.md), [backup y recuperación](docs/operacion_postgres.md), [seguridad](docs/operations/SECURITY_POLICY.md) |
| Requisitos y alcance | [requisitos.md](docs/requisitos.md) |
| Refactorización | [auditoría](docs/refactoring/AUDIT.md), [decisiones](docs/refactoring/DECISIONS.md), [validación](docs/refactoring/VALIDATION.md) |

## Antes de producción

MFA para la administración de plataforma, rate limit distribuido, recuperación
de contraseña autoservicio, simulacro completo de recuperación con RPO/RTO,
pruebas de carga del objetivo de 5 s, retención de datos personales y copia de
backups fuera del host. Almacenes, devoluciones, alertas de stock y
recomendaciones de compra siguen fuera del alcance hasta aprobar sus reglas.
