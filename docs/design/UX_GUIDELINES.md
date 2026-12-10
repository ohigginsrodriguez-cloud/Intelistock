# Pautas de experiencia

## Pantallas

- Un `h1` por pantalla, descripción breve y como máximo una acción primaria.
- Cada pantalla resuelve una tarea; flujos distintos (vender, capturar historial,
  importar) viven en rutas distintas.
- Filtros, orden y página en la URL; cambiar un filtro vuelve a la primera página.
- Listados paginados en el servidor con total visible («60 ventas…»).

## Estados obligatorios

Carga (esqueleto o `LoadingState`), vacío con siguiente paso, error con
«Reintentar», deshabilitado mientras se envía, éxito confirmado **por el
servidor** (nunca con temporizadores). Errores que el usuario debe corregir van
en línea junto al campo; los avisos emergentes solo confirman.

## Operaciones críticas

- Ventas, entradas, ajustes, bajas y anulaciones usan clave idempotente; si el
  resultado es incierto se dice y se ofrece reintentar sin duplicar.
- Nada de actualizaciones optimistas en inventario, dinero o suscripciones: la
  respuesta del servidor es la verdad y se invalidan las consultas afectadas.
- Acciones destructivas o con consecuencias piden confirmación explicando el
  efecto (qué cambia, si se puede deshacer).
- Salir de una venta con productos sin registrar pide confirmación.

## Escritura (español de México)

- Términos fijos: negocio, producto, existencias, movimiento, venta, ticket,
  captura histórica, importación, predicción, suscripción, integrante,
  administrador, operador, administración de plataforma.
- Sin jerga técnica: «Actualizar predicciones» (no «entrenar modelo»), «historial
  amplio» (no «confianza alta»), «días con información» (no «observaciones»).
- Sin notas de desarrollo ni controles que no funcionan. Si una limitación afecta
  una decisión, se explica con claridad (p. ej. demanda censurada por falta de
  existencias en Predicciones).
- Las estimaciones nunca se presentan como recomendaciones de compra.

## Formato

Importes con `formatMoney`/`formatCents` (MXN, centavos enteros), cantidades con
`formatQuantity`, fechas de calendario con `formatDate` (sin desplazamiento de
zona), instantes con `formatDateTime` en la zona del negocio. Nunca concatenar
«$» a mano.

## Móvil

La navegación es un panel; acciones principales siempre alcanzables (resumen de
venta fijo al pie); tablas con columnas secundarias ocultas y desplazamiento
interno, nunca de toda la página.
