# Base de datos

PostgreSQL 17; todo cambio por Alembic (`backend/migrations/versions/`).

## Integridad

- Pertenencia: productos, ventas, calendario, horarios, importaciones, cobertura
  y trabajos tienen `negocio_id`; las consultas de servicio filtran siempre por él.
- Dinero `Numeric(10,2)`/`Numeric(12,2)` y `Decimal` en Python.
- CHECK: existencias ≥ 0, estado de baja coherente, estado de anulación coherente,
  `tipo_venta`/`origen` coherentes, roles de negocio, estados de calendario y
  horario (cerrado sin minutos, minutos 1–1440).
- Únicos: producto por nombre y por SKU (parcial) en el negocio, idempotencia de
  ventas y operaciones, archivo importado (SHA-256), fecha de calendario,
  vigencia de horario, membresía, un trabajo activo por negocio, un artefacto
  activo por producto.

## Migraciones de la refactorización

| Revisión | Cambio | Datos existentes | Reversión |
| --- | --- | --- | --- |
| `20261209_19` | `usuarios.es_admin_plataforma`; roles de negocio `usuario`/`administrador` | Decide privilegios según `docs/operations/PLATFORM_ADMIN_MIGRATION.md` y audita | Aproximada |
| `20261209_20` | `ventas.origen`, `registrada_por`, `importacion_id`, índice por fecha; `productos.sku`; metadatos de importación; revocación de invitaciones; `sesiones.creada_en` | `origen` inferido (`caja`/`legado`/`captura_manual`/`importacion`); autor desde la bitácora cuando existe | Completa (se pierden los nuevos datos) |
| `20261209_21` | `horarios_semanales` y `horarios_semanales_dias` | No se crea horario: las fechas registradas pasan a ser excepciones | Completa |

Comandos: `alembic upgrade head`, `alembic check`, `alembic downgrade <rev>`.
Probadas en PostgreSQL con esquemas temporales
(`tests/test_refactor_migrations.py`): datos representativos, subida y bajada.
Hacer backup (ver `docs/operacion_postgres.md`) antes de migrar producción.

## Tiempo

`TIMESTAMP` sin zona: instantes en UTC (ventas actuales, auditoría,
movimientos) y fechas locales a medianoche (ventas históricas). `core/tiempo.py`
convierte y filtra por fecha local del negocio.
