# Bitácora de implementación y traspaso

Rama `refactor/product-architecture-ux` (worktree
`.claude/worktrees/refactor-product-architecture-ux`), base `81abc10` en `main`.
Sin push ni fusión. Estado: refactorización y estabilización completas; detalle
en [AUDIT.md](AUDIT.md) (§5 resolución, §6 pendientes, §7 estabilización),
[VALIDATION.md](VALIDATION.md), [DECISIONS.md](DECISIONS.md),
[TEST_COVERAGE.md](TEST_COVERAGE.md). Reglas para agentes: `AGENTS.md`.

| Fase | Commit |
| --- | --- |
| 0–1 Auditoría y P0 privilegio de plataforma | `71f5b5f` |
| 2–3 Backend (calendario, ventas, SKU, importaciones, tablero, consola, ML) | `1263880`, `fb4eeeb` |
| 4–8 Frontend TypeScript, diseño, pruebas, E2E | `01d6f06` … `30bbca9` |
| 9 Documentación y auditoría final | `5b39b69` |
| 10 Estabilización E1–E8 | `76c005d` … `6daebed` |
| 11 Traspaso | commits finales |

## Ejecutar localmente sin tocar datos existentes

Base desechable propia (no usa el volumen de `docker compose`):

```bash
docker run -d --rm --name intelistock-refactor-pg -e POSTGRES_USER=intelistock \
  -e POSTGRES_PASSWORD=test-only -e POSTGRES_DB=intelistock_e2e \
  -p 127.0.0.1:55432:5432 postgres:17-alpine
export DATABASE_URL=postgresql+psycopg://intelistock:test-only@127.0.0.1:55432/intelistock_e2e
cd backend && python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/alembic upgrade head
E2E_PASSWORD='elige-una-de-12+' .venv/bin/python ../scripts/e2e_seed.py   # se niega si ya hay cuentas
CORS_ORIGINS=http://localhost:5181 ML_MODELS_DIR=/tmp/intelistock-models \
  .venv/bin/uvicorn main:app --port 8011            # API
.venv/bin/python worker.py                         # worker (otra terminal, mismas variables)
cd ../frontend && npm ci && VITE_PROXY_TARGET=http://127.0.0.1:8011 npm run dev -- --port 5181
```

Cuentas de demostración (solo en esa base desechable; contraseña = la
`E2E_PASSWORD` elegida): `raiz` (administración de plataforma y administrador
del negocio 1), `duena` (administradora de dos negocios), `cajero` (operador).
CI usa `E2E_PASSWORD=ci-only-e2e-password` solo en su base efímera. Eliminar:
`docker stop intelistock-refactor-pg`.

## Migración desde la revisión 18 (producción o copia)

1. Backup v3 y verificación (requiere `gpg`; `docs/operacion_postgres.md`):
   `BACKUP_PASSPHRASE_FILE=/etc/intelistock/backup.key ./scripts/backup_postgres.sh`
   y `./scripts/restore_postgres_test.sh backups/intelistock_<UTC>.tar.gpg`.
2. Ver quién tiene hoy membresías `superadministrador`
   (`SELECT u.username FROM membresias m JOIN usuarios u USING (usuario_id) WHERE m.rol='superadministrador';`)
   y decidir quién administrará la plataforma.
3. Migrar con lista explícita (recomendado; un nombre inexistente o inactivo hace
   fallar la migración sin cambios):
   `INTELISTOCK_PLATFORM_ADMINS="persona" docker compose -f compose.prod.yml run --rm -e INTELISTOCK_PLATFORM_ADMINS migrate alembic upgrade head`
   (aplica 19, 20 y 21; después `alembic check`).
4. Revisar: `docker compose exec api python manage_platform_admins.py review`,
   luego `confirm` / `revoke --username …`; sin administradores, `grant --username …`.
   Detalle: `docs/operations/PLATFORM_ADMIN_MIGRATION.md`.
5. Desplegar API, worker y web de esta rama juntos (las rutas `/lote`,
   `/admin/listado` y `/resumen` ya no existen).

## Fusión y reversión recomendadas

- Fusión: PR de la rama a `main` con revisión humana y CI en verde (el job `e2e`
  aún no ha corrido en GitHub); merge sin squash para conservar las fases.
- Antes de desplegar: backup v3 verificado (paso 1).
- Reversión: preferir corrección hacia adelante. Si hay que volver atrás,
  desplegar la imagen anterior **y** restaurar el backup previo con
  `restore_postgres.sh --confirm`. `alembic downgrade 20261207_18` es aproximado
  y reabre la escalada de privilegios: solo con backup y como último recurso.

## Bloqueos antes de producción

- Revisión de accesos de plataforma tras migrar (paso 4).
- Simulacro de recuperación con `compose.prod.yml` en staging y medición de RPO/RTO.
- MFA o reautenticación para la administración de plataforma.
- Rate limit distribuido y recuperación de contraseña autoservicio.
- Primera ejecución de CI en GitHub Actions.

## Para retomar

1. Leer `AGENTS.md` y AUDIT.md §6–7.
2. Pruebas: `docs/operations/DEVELOPMENT.md` (backend contra PostgreSQL,
   frontend, E2E, `scripts/backup_test/run.sh`).
3. Siguientes tareas: «Seguimiento priorizado» (AUDIT.md §6) y huecos P3 de
   TEST_COVERAGE.md. No hay trabajo a medias en el árbol.
