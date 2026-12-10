# Validación (2026-12-10)

Resultados reales en la rama `refactor/product-architecture-ux`. PostgreSQL 17
desechable en un contenedor aparte; el stack Docker del usuario no se tocó.

## Comandos y resultados

| Comprobación | Comando | Resultado |
| --- | --- | --- |
| Migraciones | `alembic upgrade head && alembic check` | OK, sin diferencias de esquema |
| Backend (con PostgreSQL) | `pytest -q` | **227 pasan**, 0 fallan, 0 omitidas |
| Estilo backend | `ruff check backend scripts` | Sin hallazgos |
| Tipos frontend | `npm run typecheck` (`tsc --noEmit`, estricto) | Sin errores |
| Lint frontend | `npm run lint` | Sin errores ni avisos |
| Pruebas frontend | `npm run test` | **41 pasan** (7 archivos) |
| Build | `npm run build` | OK; entrada 404 KB (127 KB gzip), pantallas 3–14 KB |
| Dependencias npm | `npm audit --audit-level=high` | 0 vulnerabilidades |
| Dependencias Python | `pip-audit -r backend/requirements.txt` (2.9.0) | Sin vulnerabilidades conocidas |
| E2E + axe (base de revisión) | `npm run test:e2e` | **9 pasan** |
| E2E + axe (base de `scripts/e2e_seed.py`, como en CI) | `E2E_BASE_URL=…5181 npm run test:e2e` | **9 pasan** |
| Backup v2 ida y vuelta | dump real → empaquetar/cifrar → `decrypt_backup.sh` → `pg_restore --exit-on-error` | OK (rev. `20261209_21`, 289 ventas); alteración detectada por `SHA256SUMS` |

## Matriz de regresión

| Funcionalidad | Esperado | Tipo de prueba | Resultado |
| --- | --- | --- | --- |
| Privilegio de plataforma | Rol de negocio nunca da acceso global; migración audita y excluye dueños aprovisionados | Integración + migración PostgreSQL + CLI | Pasa |
| Último administrador | El negocio conserva al menos uno | Integración | Pasa |
| Venta | Empieza vacía; idempotente; conflicto de precio/stock con código; reintento con la misma clave tras error de red | Unidad, integración UI, API, E2E | Pasa |
| Ventas concurrentes | Sin sobreventa | Integración PostgreSQL (existente) | Pasa |
| Anulación | Restaura existencias, auditada | E2E + API | Pasa |
| Exportación | Todas las ventas filtradas, fórmulas neutralizadas | API + UI | Pasa |
| Aislamiento | Venta/trabajo/producto ajeno = 404 igual que inexistente; URL de negocio ajeno sin datos | API + UI | Pasa |
| Borrado de ventas | No existe | API | Pasa |
| Calendario | Excepción > horario > sin configurar; horario no reescribe el pasado; lote preserva excepciones; simplificar solo futuras | API | Pasa |
| Calidad de datos | Distingue cero confirmado de faltante | API | Pasa |
| Tablero | Agregados importados no cuentan como tickets | API | Pasa |
| Plataforma | Métricas de acceso y proximidad separadas; detalle sin datos operativos; invitación revocada inutilizable | API + UI + E2E | Pasa |
| Sesiones | Cerrar las demás sin tokens | API | Pasa |
| ML | Backtest elige línea base si el modelo no mejora; métricas sin división entre cero; artefacto guarda evaluación | Unidad | Pasa |
| Navegación | Guardas por rol, cuenta sin negocio, negocio suspendido, menú de perfil | Integración UI + E2E | Pasa |
| Accesibilidad | Sin violaciones axe serias/críticas | E2E en 17 pantallas (claro y oscuro) + consola | Pasa |
| Responsive | Sin desbordamiento horizontal a 360 px | E2E | Pasa |
| Diálogo | Foco atrapado, Escape, retorno de foco | Unidad | Pasa |

## Revisión visual

Se inspeccionaron capturas del navegador en 1024/1280 px y 390 px, claro y
oscuro: inicio, nueva venta (incluido carrito móvil y protección de salida),
detalle de venta, historial, inventario y diálogos, predicciones (con worker
real), calidad de datos, horario, equipo, importación, seguridad, consola y
detalle de negocio. Correcciones derivadas: contraste del primario, botón de
peligro en oscuro, contraste del mapa de días, etiqueta del archivo,
desbordamiento de tablas, carrito en tarjetas, barras de desplazamiento y pasos
en móvil, capitalización del mes y lista de excepciones acotada.

## No ejecutado

- Simulacro completo de `restore_postgres.sh` con `compose.prod.yml` y medición de
  RPO/RTO (requiere un entorno de staging; no se usó el stack del usuario).
- Pruebas con lectores de pantalla reales y con personas usuarias.
- Pruebas de carga del objetivo de 5 s.
- El job E2E de CI se validó localmente con la misma secuencia; aún no corrió en
  GitHub Actions (no se hizo push).
