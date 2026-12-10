# Instrucciones para agentes — IntelliStock

## Alcance y seguridad

- Este repositorio es un prototipo para un piloto administrado; no declares que
  está listo para producción.
- Nunca borres datos locales, volúmenes de Docker, migraciones ni configuración
  sin instrucción explícita. No ejecutes `docker compose down -v`,
  `git reset --hard` ni semillas demo sobre negocios con datos.
- No leas, muestres ni incluyas secretos de `.env`, cookies, tokens o
  contraseñas en resultados, commits o documentación.
- Conserva PostgreSQL, FastAPI, React/Vite/TypeScript y los contratos de API
  salvo que la tarea pida cambiarlos.

## Estructura

- `backend/`: `routers/` (HTTP), `service/` (casos de uso, dueños de la
  transacción), `models/`, `security/` (política y dependencias), `core/`,
  `ml/src/`, `worker.py`, `migrations/`.
- `frontend/src/`: `app/` (rutas, layouts, guardas, proveedores) → `features/*`
  → `shared/*`. `shared` no importa `features`; entre features solo `index.ts` o
  `api.ts`. Todo acceso HTTP pasa por `shared/api/client.ts`.
- Documentación: `docs/architecture/`, `docs/product/`, `docs/design/`,
  `docs/ml/`, `docs/operations/`, `docs/refactoring/`.

## Invariantes del dominio (detalle en `docs/product/BUSINESS_RULES.md`)

- Venta actual: ticket de una o más líneas, transaccional, idempotente, con
  bloqueo de filas; el servidor calcula totales con Decimal.
- Ventas históricas (captura o importación) no modifican existencias; las
  importaciones son totales diarios (`origen = importacion`), no tickets.
- Existencias solo cambian por entradas, ajustes, ventas y anulaciones auditadas.
- Calendario: excepción > horario vigente > sin configurar; un horario no
  reescribe el pasado.
- Roles de negocio: `usuario` (operador) y `administrador`. El acceso de
  plataforma es `usuarios.es_admin_plataforma`, nunca una membresía.
- No inventes reglas para almacenes, devoluciones, alertas, costos o
  recomendaciones de compra: documenta el bloqueo.

## Interfaz

Sigue `docs/design/DESIGN_SYSTEM.md` y `UX_GUIDELINES.md`: solo tokens (sin
hexadecimales en componentes), componentes de `shared/components`, textos en
español de México sin jerga técnica, estados de carga/vacío/error, nada de
controles sin función ni métricas inventadas. Claves de TanStack Query con el
negocio; sin actualizaciones optimistas en dinero o inventario.

## Forma de trabajo

- Inspecciona antes de editar y conserva el estilo. Cambios funcionales en un
  worktree, no en `main`. Alcance acotado; sin refactors ajenos.
- Todo cambio de esquema por Alembic con prueba en PostgreSQL
  (`tests/test_refactor_migrations.py`).
- Comprobaciones antes de entregar:
  - Backend: `pytest -q` y `alembic check` desde `backend/`; `ruff check backend scripts`.
  - Frontend: `npm run typecheck && npm run lint && npm run test && npm run build` desde `frontend/`.
  - Cambios de interfaz: E2E con axe (`docs/operations/DEVELOPMENT.md`).
- Informa archivos modificados, pruebas ejecutadas con su resultado real y
  riesgos pendientes. No hagas `push` ni fusiones a `main` sin aprobación.
