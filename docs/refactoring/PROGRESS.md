# Bitácora de implementación

Registro persistente para que otra persona o agente pueda retomar el trabajo.
Rama: `refactor/product-architecture-ux` (worktree
`.claude/worktrees/refactor-product-architecture-ux`).

PostgreSQL de pruebas (desechable, no es el stack del usuario):

```bash
docker run -d --rm --name intelistock-refactor-pg -e POSTGRES_USER=intelistock \
  -e POSTGRES_PASSWORD=test-only -e POSTGRES_DB=intelistock_test \
  -p 127.0.0.1:55432:5432 postgres:17-alpine
export DATABASE_URL=postgresql+psycopg://intelistock:test-only@127.0.0.1:55432/intelistock_test
```

## Fases

| Fase | Estado | Notas |
| --- | --- | --- |
| 0 Auditoría y línea base | Completa | `AUDIT.md` |
| 1 Correcciones críticas (backend) | En curso | |
| 2 Fundamentos frontend | Pendiente | |
| 3 Sistema de diseño | Pendiente | |
| 4 Ventas e inventario | Pendiente | |
| 5 Gestión (importaciones, calendario, configuración, cuenta) | Pendiente | |
| 6 Consola de plataforma | Pendiente | |
| 7 Tablero, predicciones, ML | Pendiente | |
| 8 Estabilización y documentación | Pendiente | |
