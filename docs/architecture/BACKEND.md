# Backend

FastAPI + SQLAlchemy 2 + Alembic + PostgreSQL.

## Capas

| Capa | Responsabilidad | Ejemplo |
| --- | --- | --- |
| `routers/` | HTTP: validación Pydantic, autorización, mapeo de errores, serialización | `routers/ventas.py` |
| `service/` | Casos de uso y reglas; **dueños de la transacción** (`commit`/`rollback`) | `ventas_service.registrar_venta` |
| `models/` | ORM (`db_models.py`) y esquemas (`schemas.py`) | |
| `security/` | Política pura (`permissions.py`) y dependencias HTTP (`dependencies.py`) | |
| `core/` | Reloj UTC, fecha local (`tiempo.py`), errores de dominio, CSV seguro | |
| `ml/src/` | Preprocesamiento, entrenamiento, evaluación, inferencia (sin base de datos) | |
| `worker.py` | Cola en PostgreSQL con lease y latido; publica artefactos | |

## Transacciones y concurrencia

- Venta: bloqueo `FOR UPDATE` de productos en orden de id, validación de todas
  las líneas, escritura de venta, detalles, movimientos y auditoría; un `commit`.
- Anulación, entrada, ajuste y baja: una operación administrativa idempotente
  (clave + huella) con bloqueo de fila y auditoría en la misma transacción.
- Colisiones de idempotencia concurrentes resueltas por restricción única y
  relectura.
- Importación: un archivo, una transacción.
- Las pruebas de integración en PostgreSQL cubren ventas concurrentes.

## Autorización

`identidad_actual` (cookie) → `identidad_con_csrf` (escrituras) →
`exigir_permiso(negocio, permiso)` (membresía + suscripción + rol) o
`admin_plataforma` (`usuarios.es_admin_plataforma`). Los recursos por id
(venta, producto) se resuelven unidos a la membresía: «no existe» y «es de otro
negocio» responden igual (404).

## Errores

`HTTPException` con `detail` en español; conflictos de dominio con
`ErrorDominio` → `{detail, code, …}` (`stock_insuficiente`, `precio_cambiado`,
`producto_inactivo`). 503 si la base no responde; 500 genérico sin trazas. Cada
respuesta lleva `X-Request-ID` y `Server-Timing`; el log usa la plantilla de ruta.

## Salud

`/live` (proceso), `/ready` y `/health` (consultan PostgreSQL). El worker no
expone salud: su estado se observa en la consola (trabajos y último latido).
