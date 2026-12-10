# Integración actual del módulo de predicción

**Estado: prototipo.** La API corre con `uvicorn main:app` y el entrenamiento
con `python worker.py`, ambos desde `backend/`. No se usan las antiguas rutas
en memoria. Esta nota describe lo que existe, no una garantía de precisión.

1. `POST /importacion/ventas?negocio_id=N` recibe un CSV/XLSX con `fecha`,
   `producto`, `cantidad` y `precio_unitario` y guarda ventas en PostgreSQL.
2. `GET /ml/estado?negocio_id=N` revisa el historial disponible.
   Solo considera fechas `abierto` o `horario_reducido` incluidas en una
   cobertura histórica confirmada. En esas fechas una ausencia de venta se
   representa como cero; `cerrado`, `sin_dato` y fechas sin cobertura se
   excluyen.
3. `POST /ml/entrenar?negocio_id=N` devuelve HTTP 202 con un trabajo persistente.
   Un único proceso `python worker.py` entrena por negocio fuera de la API.
   `GET /ml/trabajos?negocio_id=N` y `GET /ml/trabajos/{id}` permiten consultar
   el estado (`pendiente`, `ejecutando`, `completado`, `fallido`). Solo un
   entrenamiento activo por negocio; solicitudes repetidas devuelven el mismo
   trabajo. Cada ejecución escribe un directorio versionado en `ML_MODELS_DIR`
   (en Docker, volumen compartido `ml_models`). El worker solo activa el lote en
   PostgreSQL si conserva el lease al terminar; predicción nunca busca modelos
   por un nombre reconstruido.
4. `POST /ml/predecir?negocio_id=N&producto_id=P&horizonte_dias=15&unidad_horizonte=operativo`
   predice 15 o 30 días. `unidad_horizonte` acepta `operativo` o `calendario`;
   se conserva `calendario` por defecto para clientes anteriores. El modo
   operativo exige suficientes fechas futuras abiertas o de horario reducido y
   no inventa aperturas faltantes. El resultado representa demanda estimada,
   **no** una cantidad recomendada de compra.

El código de conexión entre base de datos y ML está en
`service/pipeline_service.py`. Las estructuras ML están en
`ml/src/schema.py`. Los modelos existentes generados en sesiones anteriores
no se registran automáticamente como activos: después de aplicar la migración
`20261204_12` hay que solicitar un entrenamiento nuevo. No deben usarse para
validar la precisión de un modelo nuevo.

## Estado de los pendientes anteriores (2026-12-10)

- Calendario futuro: resuelto con horario semanal versionado (`/negocios/{id}/horario-semanal`),
  sin materializar fechas.
- Comparación contra referencias simples y MAE sin fuga: resuelto con backtest
  multipaso (`ml/src/evaluation.py`, `docs/ml/EVALUATION.md`).
- Siguen pendientes: vigencia histórica del catálogo para productos sin ventas,
  validación con datos de varios negocios, varias réplicas del worker bajo carga,
  retención de ejecuciones antiguas y cualquier recomendación de compra (bloqueada
  por reglas de dominio).

Documentación vigente: [predicción](../docs/ml/FORECASTING.md),
[evaluación](../docs/ml/EVALUATION.md), [matriz de requisitos](../docs/requisitos.md).
