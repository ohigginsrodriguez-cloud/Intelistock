# Validación (2026-12-10, estabilización)

Resultados reales en la rama `refactor/product-architecture-ux`. PostgreSQL 17
desechable en contenedores aparte; el stack Docker del usuario no se tocó.

## Comandos y resultados

| Comprobación | Comando | Resultado |
| --- | --- | --- |
| Migraciones | `alembic upgrade head && alembic check` | OK, sin diferencias de esquema |
| Backend (con PostgreSQL) | `pytest -q` | **231 pasan**, 0 fallan |
| Estilo backend | `ruff check backend scripts` | Sin hallazgos |
| Tipos frontend | `npm run typecheck` (estricto) | Sin errores |
| Lint frontend | `npm run lint` | Sin errores ni avisos |
| Pruebas frontend | `npm run test` | **75 pasan** (9 archivos) |
| Build | `npm run build` | OK; entrada 404 KB (127 KB gzip) |
| Dependencias npm | `npm audit --audit-level=high` | 0 vulnerabilidades |
| Dependencias Python | `pip-audit -r backend/requirements.txt` (2.9.0) | Sin vulnerabilidades conocidas |
| E2E + axe (base de revisión) | `npm run test:e2e` | **9 pasan** |
| E2E + axe (base de `scripts/e2e_seed.py`, como en CI) | `E2E_BASE_URL=…5181 npm run test:e2e` | **9 pasan** |
| Backup v3 de punta a punta | `scripts/backup_test/run.sh` | **11 de 11** (ver abajo) |

Backend: 231 = 227 previas + 8 nuevas (migración, revocación, recuperación de
ventas) − 4 eliminadas con la ruta de lote del calendario.

## Backup y restauración (infraestructura desechable)

Proyecto Compose propio `intelistock-backuptest`, datos sembrados y 8 artefactos
entrenados por el worker real (4 activos): descifrado y verificación; un byte
alterado se rechaza sin dejar archivos; clave incorrecta se rechaza;
restauración en base temporal con los 4 artefactos activos presentes; la base
temporal se elimina; un artefacto faltante hace fallar el backup sin publicar;
una interrupción (SIGTERM) no deja parciales; restauración completa con
`restore_postgres.sh` sobre ventas borradas recupera las 288 ventas; los modelos
restaurados se cargan; un backup v2 se descifra con aviso; la clave no aparece
en los argumentos de ningún proceso.

## Matriz de regresión (cambios de esta fase)

| Funcionalidad | Esperado | Tipo | Resultado |
| --- | --- | --- | --- |
| Migración de privilegios | Cierra ante la duda; lista inválida o parcial revierte todo | Migración PostgreSQL | Pasa |
| Revocación | Sesión abierta pierde acceso al instante | API | Pasa |
| Venta con respuesta perdida | Se recupera sin duplicar, también tras recargar | API, integración UI, navegador real | Pasa |
| Venta en curso | Ticket congelado, sin doble envío, protección de salida | Integración UI | Pasa |
| Otra pestaña / otra cuenta | No se mezclan ni se pierden tickets | Integración UI, API | Pasa |
| ProductPicker | Nunca resultados obsoletos; SKU exacto; sin adivinar códigos | Integración UI, navegador real | Pasa |
| Cliente HTTP | Tiempo límite completo, señal cancelada, respuestas inválidas | Unidad | Pasa |
| Activación | Sin CSRF de otra sesión | Integración UI | Pasa |
| Enlaces en texto | No dependen solo del color | E2E axe (claro y oscuro) | Pasa |

Matriz de la fase anterior y cobertura completa: [TEST_COVERAGE.md](TEST_COVERAGE.md).

## Revisión visual

Navegador real, escritorio y 390 px, tema oscuro (el claro lo cubren las pruebas
axe): tablero, nueva venta (búsqueda, lector, venta sin confirmar, recuperación
tras recarga, volver a editar), historial y predicciones.

## No ejecutado

- Simulacro con `compose.prod.yml` real (Caddy, TLS) y medición de RPO/RTO.
- Lectores de pantalla reales, pruebas con personas usuarias y de carga.
- Los jobs de CI (incluido E2E) no han corrido en GitHub Actions: no se hizo push.
