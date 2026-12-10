# Bitácora de implementación

Rama: `refactor/product-architecture-ux` (worktree `.claude/worktrees/refactor-product-architecture-ux`).

PostgreSQL de pruebas desechable (no es el stack del usuario):

```bash
docker run -d --rm --name intelistock-refactor-pg -e POSTGRES_USER=intelistock \
  -e POSTGRES_PASSWORD=test-only -e POSTGRES_DB=intelistock_test \
  -p 127.0.0.1:55432:5432 postgres:17-alpine
export DATABASE_URL=postgresql+psycopg://intelistock:test-only@127.0.0.1:55432/intelistock_test
```

## Estado (2026-12-09)

| Fase | Estado |
| --- | --- |
| 0 Auditoría | Completa (`AUDIT.md`) |
| 1 P0 privilegios de plataforma + correcciones críticas | Completa (migración 19) |
| 2 Backend: calendario efectivo, ventas, SKU, importaciones, tablero, plataforma, sesiones, ML con backtest | Completa (migraciones 20–21) |
| 3–7 Frontend TS (router, Query, diseño, todos los módulos, consola) | Completa y revisada en navegador |
| 8 Validación | Backend 224 pruebas (con PostgreSQL), frontend 41, E2E Playwright+axe 6/6 + 1 de modo oscuro sin ejecutar aún |

## Pendiente

- Ejecutar y ajustar la prueba E2E «modo oscuro» (`e2e/app.spec.ts`).
- CI: quitar `|| true` de `npm audit` (hoy 0 vulnerabilidades), agregar `npm run typecheck`.
- Documentación: `docs/design/*`, `docs/architecture/*`, `docs/product/PERMISSIONS.md`, ADR, `DECISIONS.md`, `VALIDATION.md`, actualizar README/AGENTS.md.
- Backup de `ml_models` (documentado como limitación).
- Operador: revisar `python manage_platform_admins.py list` tras migrar (la migración 19 conserva el acceso efectivo previo).
