# Desarrollo local y pruebas

## Requisitos

Python 3.12+, Node 22+, PostgreSQL 17 (o Docker), y para E2E el Chromium de
Playwright (`npx playwright install chromium`).

## Backend

```bash
cd backend
pip install -r requirements-dev.txt
export DATABASE_URL=postgresql+psycopg://usuario:clave@localhost:5432/intelistock_dev
alembic upgrade head
uvicorn main:app --reload --no-access-log            # API en :8000
python worker.py                                     # worker de predicciones
```

`ML_MODELS_DIR` define dónde se escriben los modelos (API y worker deben
compartirlo).

## Frontend

```bash
cd frontend
npm ci
npm run dev        # Vite en :5173, /api se redirige a VITE_PROXY_TARGET (por defecto :8000)
```

## Comprobaciones

| Qué | Comando | Dónde |
| --- | --- | --- |
| Pruebas backend | `pytest -q` (con `DATABASE_URL` de PostgreSQL corre también integración y migraciones) | `backend/` |
| Migraciones | `alembic upgrade head && alembic check` | `backend/` |
| Estilo backend | `ruff check backend scripts` | raíz |
| Tipos frontend | `npm run typecheck` | `frontend/` |
| Lint frontend | `npm run lint` | `frontend/` |
| Pruebas frontend | `npm run test` | `frontend/` |
| Build | `npm run build` | `frontend/` |
| E2E + accesibilidad | ver abajo | `frontend/` |

Las pruebas de integración crean y borran esquemas `test_*` temporales; nunca
apuntes `DATABASE_URL` a datos reales.

## Pruebas E2E (Playwright + axe)

Requieren API, web y una base **vacía y desechable**:

```bash
createdb intelistock_e2e
export DATABASE_URL=postgresql+psycopg://…/intelistock_e2e E2E_PASSWORD='una-clave-de-prueba-larga'
(cd backend && alembic upgrade head)
python scripts/e2e_seed.py                       # se niega si la base tiene cuentas
(cd backend && uvicorn main:app --port 8010) &
(cd frontend && VITE_PROXY_TARGET=http://127.0.0.1:8010 npm run dev -- --port 5180) &
cd frontend && E2E_PASSWORD=… npm run test:e2e
```

Cuentas creadas: `raiz` (plataforma), `duena` (administradora de dos negocios),
`cajero` (operador). Cubren login/logout, inventario, venta, anulación,
permisos, consola, móvil sin desbordamiento y axe (WCAG 2.2 AA, impacto serio o
crítico) en 17 pantallas en modo claro y oscuro y en la consola.

## Prueba de backup y restauración

```bash
./scripts/backup_test/run.sh
```

Proyecto Compose desechable propio (`intelistock-backuptest`); requiere Docker,
`gpg`, `openssl` y una imagen del backend (`BACKEND_IMAGE`). Detalle en
`docs/operacion_postgres.md`.

## Datos de demostración

`seed_demo.py --negocio-id N` siembra historial diario (como importaciones),
cobertura y horario semanal **solo** en un negocio sin ventas.
