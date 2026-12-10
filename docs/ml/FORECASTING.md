# Predicción de ventas

## Qué estima

**Ventas observadas futuras** (unidades) por producto para los próximos 15 o 30
días calendario, o días de apertura. No es la demanda real ni una
recomendación de compra.

## Datos

- Ventas vigentes (actuales e históricas), agrupadas por fecha local.
- Solo días **operativos** (abiertos u horario reducido según el calendario
  efectivo) dentro de periodos **confirmados** en Calidad de datos. Los días
  abiertos sin ventas en esos periodos cuentan como cero; los no confirmados,
  cerrados, sin información o sin configurar se excluyen (no se rellenan con
  cero).
- Mínimo para entrenar: 30 días con información en algún producto; recomendado 90.

## Variables

Día de la semana, día del mes, mes, fin de semana, `venta_lag_1/7/14` y
`media_movil_7`. **Los rezagos son observaciones operativas, no días
calendario**: `venta_lag_7` es la séptima observación anterior. Entrenamiento e
inferencia usan la misma semántica; la media móvil se calcula con `shift(1)` (sin
fuga del objetivo).

## Métodos

Ver [EVALUATION.md](EVALUATION.md). Con menos de 20 observaciones se usa un
suavizado exponencial; con más, el método con menor error en backtest entre
Random Forest, media móvil (7) e ingenuo estacional.

## Ciclo de vida

`POST /ml/entrenar` encola un trabajo (uno activo por negocio). `worker.py` lo
toma con lease y latido, entrena en un directorio por ejecución, escribe cada
artefacto de forma atómica y publica el lote en la misma transacción que cierra
el trabajo; un fallo conserva los modelos anteriores. Al iniciar, el worker
recupera trabajos con lease vencido (> 30 min).

## Seguridad de artefactos

Se cargan con `joblib` (pickle): solo archivos que el worker escribió dentro de
`ML_MODELS_DIR`, registrados en `modelos_artefactos` del mismo negocio, con
ruta relativa verificada y contrato de versión compatible. Nunca rutas elegidas
por el usuario. El volumen se respalda junto con la base (`docs/operacion_postgres.md`).

## Limitaciones conocidas

- **Ventas censuradas**: cuando un producto se quedó sin existencias, cero ventas
  no significa cero demanda. No se corrige (no hay historial de disponibilidad);
  la interfaz lo advierte.
- Sin intervalos de predicción: no hay método validado de cobertura.
- Sin recomendaciones de compra: faltan reglas de tiempo de entrega, inventario
  en tránsito, mínimos de proveedor y nivel de servicio.
