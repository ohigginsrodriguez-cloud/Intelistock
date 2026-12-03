# Integración actual del módulo de predicción

**Estado: prototipo.** El único punto de entrada activo es
`uvicorn main:app`, ejecutado desde `backend/`. No se usan las antiguas rutas
en memoria. Esta nota describe lo que existe, no una garantía de precisión.

1. `POST /importacion/ventas?negocio_id=N` recibe un CSV/XLSX con `fecha`,
   `producto`, `cantidad` y `precio_unitario` y guarda ventas en PostgreSQL.
2. `GET /ml/estado?negocio_id=N` revisa el historial disponible.
3. `POST /ml/entrenar?negocio_id=N` entrena modelos por producto en el negocio
   y persiste artefactos en `ML_MODELS_DIR` (en Docker, volumen `ml_models`).
4. `POST /ml/predecir?negocio_id=N&producto_id=P&horizonte_dias=15`
   predice 15 o 30 días. El resultado representa demanda estimada, **no**
   una cantidad recomendada de compra.

El código de conexión entre base de datos y ML está en
`service/pipeline_service.py`. Las estructuras ML están en
`ml/src/schema.py`. Los modelos existentes generados en sesiones anteriores
no deben usarse para validar la precisión de un modelo nuevo.

## Pendiente para Release 2

- Aislar las operaciones por usuario y negocio: actualmente no hay permisos.
- Reconstruir ventas diarias incluyendo cero ventas cuando el negocio estuvo
  abierto, con datos fiables de existencias y días de cierre.
- Medir MAE sin fuga de información, comparar contra una referencia simple y
  verificar el desempeño con datos de distintos negocios.
- Hacer el entrenamiento asíncrono para las transacciones de hasta 5 segundos.
- Versionar modelos, definir vencimiento/reentrenamiento y calcular la
  recomendación con demanda, stock, horizonte y umbral acordado.

Véase [matriz de requisitos](../docs/requisitos.md).
