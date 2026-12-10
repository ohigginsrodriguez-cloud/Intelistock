# Bitácora de implementación

Rama: `refactor/product-architecture-ux` (worktree
`.claude/worktrees/refactor-product-architecture-ux`). Sin push ni fusión.

| Fase | Estado | Commit |
| --- | --- | --- |
| 0 Auditoría y línea base | Completa | `71f5b5f` (AUDIT.md) |
| 1 P0 privilegio de plataforma | Completa; endurecida con remediación explícita | `71f5b5f`, `30bbca9` |
| 2 Backend: calendario, ventas, SKU, importaciones, tablero | Completa | `1263880` |
| 3 Backend: plataforma, sesiones, evaluación ML | Completa | `fb4eeeb` |
| 4–7 Frontend TS, diseño, todos los módulos, consola | Completa | `01d6f06`, `00eb3d3` |
| 8 Pruebas frontend y E2E con axe | Completa | `4b11fae`, `30bbca9` |
| 9 CI, backup de modelos, documentación, auditoría final | Completa | `5b39b69` |
| 10 Estabilización (auditoría independiente E1–E8) | Completa | `76c005d` … último commit |

Validación: ver [VALIDATION.md](VALIDATION.md). Pendientes reales: ver
«Seguimiento» en [AUDIT.md](AUDIT.md).

## Retomar

```bash
docker run -d --rm --name intelistock-refactor-pg -e POSTGRES_USER=intelistock \
  -e POSTGRES_PASSWORD=test-only -e POSTGRES_DB=intelistock_test \
  -p 127.0.0.1:55432:5432 postgres:17-alpine
```

Comandos de prueba en `docs/operations/DEVELOPMENT.md`.
