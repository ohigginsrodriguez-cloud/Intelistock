# Reglas de negocio

Reglas implementadas y verificadas por pruebas. Lo que no está aquí no está
definido: ver «Bloqueos de dominio».

## Ventas

- **Venta actual (ticket).** Una o más líneas, una por producto (agregar el mismo
  producto incrementa la cantidad). El servidor bloquea los productos en orden de
  id, valida actividad, existencias y precio, descuenta inventario y registra
  movimientos en **una** transacción. El total lo calcula el servidor con Decimal.
- **Precio.** Se usa el precio vigente del catálogo. Si quien registra envió el
  precio que vio y ya no coincide, la venta se rechaza (409 `precio_cambiado`) para
  confirmar el nuevo total.
- **Idempotencia.** `Idempotency-Key` obligatoria. Reintentar con la misma clave
  y contenido devuelve la venta original sin descontar dos veces; otra clave tras
  un error de red podría duplicar.
- **Envío y recuperación.** Antes de enviar, la interfaz guarda la operación (clave
  y copia exacta del ticket) en el navegador, por cuenta y negocio. Mientras no se
  resuelva no se puede iniciar otra venta en ese negocio, el ticket queda
  congelado y reintentar usa la misma clave. Tras recargar, navegar o desde otra
  pestaña se consulta `GET /ventas/operaciones/{clave}` (sin efectos, solo la
  cuenta que la envió): 200 confirma, 404 significa que no se registró. Solo tras
  un 404 y pasados 30 s del último envío se puede liberar para editar. Un rechazo
  definitivo (4xx de negocio) libera la operación y conserva el ticket.
- **Anulación.** Solo ventas actuales vigentes, completa, con motivo, idempotente
  y auditada; restaura existencias en la misma transacción. Sin devoluciones
  parciales.
- **Origen** (`ventas.origen`): `caja` (ticket real), `legado` (registro anterior
  sin clave; no se usa como ticket), `captura_manual` (ticket histórico
  transcrito), `importacion` (total de un día de un archivo, **no** es un ticket).
- **Históricas** (captura e importación) no modifican existencias y pueden
  referir productos dados de baja.

## Métricas

- Ingresos: ventas vigentes de cualquier origen, por fecha local del negocio.
- Tickets y ticket promedio: solo origen `caja`.
- Valor de inventario: existencias × precio de venta. No hay costos: no se
  muestra costo de inventario ni utilidad.
- La tendencia distingue días con ventas, abiertos sin ventas, cerrados y sin
  información; un día sin información no se muestra como cero.

## Inventario

- Los productos nuevos empiezan en cero; existencias iniciales se registran como
  primera entrada. Las existencias no se editan como dato del producto: cambian
  por entradas (suman), ajustes a un saldo contado (con confirmación si reduce),
  ventas y anulaciones. Todas exigen motivo y se auditan.
- Existencias nunca negativas (restricción de base de datos).
- Baja lógica: el producto conserva historial y no admite ventas ni entradas.
- SKU opcional, único por negocio, mayúsculas, `[A-Z0-9][A-Z0-9._/-]{0,63}`. No se
  fabrican SKU.

## Importaciones

- Archivo CSV/XLSX ≤ 10 MB con `fecha, producto, cantidad, precio_unitario` y `sku`
  opcional. Validación previa sin escrituras; confirmación explícita.
- Conciliación: si la fila trae SKU se usa solo el SKU; si no, el nombre exacto.
  Nunca se crean ni fusionan productos. Las filas no reconocidas se omiten y se
  informan.
- Atomicidad: un archivo se guarda completo o nada. El mismo archivo (SHA-256)
  se rechaza. Archivos distintos no pueden deduplicarse con certeza (no hay número
  de ticket): la validación avisa de filas cuya fecha y producto ya tienen ventas.

## Calendario

- Precedencia para cada fecha: **excepción** explícita > **horario semanal**
  vigente ese día > **sin configurar** (nunca se asume abierto).
- Un horario nuevo solo entra en vigor desde hoy (fecha local): no reescribe el
  pasado. Correcciones históricas = excepciones.
- El lote semanal heredado conserva las fechas ya registradas salvo
  `sobrescribir_existentes`. «Simplificar» quita solo fechas **futuras** idénticas
  al horario.
- Cerrado y «sin información» no admiten minutos; minutos ≤ 1440.
- La misma resolución (`service/calendario_service.py`) alimenta calendario,
  calidad de datos, tablero y predicciones.

## Calidad de datos

- Confirmar un periodo (solo días ya terminados) declara que sus ventas están
  completas: los días abiertos sin ventas cuentan como cero. Sin confirmación son
  «información faltante» y no se usan.

## Suscripción

- Acceso: `activo`, `suspendido`, `vencido` (activo con fecha pasada, en fecha
  local). Proximidad: `sin_vencimiento`, `normal`, `por_vencer`
  (≤ `PLATAFORMA_DIAS_POR_VENCER`, 15 por defecto), `vencida`. Son dimensiones
  independientes.

## Moneda, zona y formato

- Solo MXN. Zona del negocio fija: `America/Mexico_City` (no configurable aún).
- Ventas actuales guardan instante UTC; históricas guardan la fecha local.

## Bloqueos de dominio (no implementados a propósito)

Almacenes/sucursales, devoluciones parciales, alertas y umbrales de stock,
recomendaciones de compra, costos y utilidad, reportes formales, zona horaria y
moneda configurables, recuperación de contraseña autoservicio, MFA, suplantación
de soporte. Cada uno requiere reglas aprobadas (ver `docs/requisitos.md`).
