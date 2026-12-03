# Integración actual del módulo de predicción

**Estado: prototipo.** La API corre con `uvicorn main:app` y el entrenamiento
con `python worker.py`, ambos desde `backend/`. No se usan las antiguas rutas
en memoria. Esta nota describe lo que existe, no una garantía de precisión.

1. `POST /importacion/ventas?negocio_id=N` recibe un CSV/XLSX con `fecha`,
   `producto`, `cantidad` y `precio_unitario` y guarda ventas en PostgreSQL.
2. `GET /ml/estado?negocio_id=N` revisa el historial disponible.
3. `POST /ml/entrenar?negocio_id=N` devuelve HTTP 202 con un trabajo persistente.
   Un único proceso `python worker.py` entrena por negocio fuera de la API.
   `GET /ml/trabajos?negocio_id=N` y `GET /ml/trabajos/{id}` permiten consultar
   el estado (`pendiente`, `ejecutando`, `completado`, `fallido`). Solo un
   entrenamiento activo por negocio; solicitudes repetidas devuelven el mismo
   trabajo. Los artefactos se reemplazan atómicamente en `ML_MODELS_DIR`
   (en Docker, volumen compartido `ml_models`).
4. `POST /ml/predecir?negocio_id=N&producto_id=P&horizonte_dias=15`
   predice 15 o 30 días. El resultado representa demanda estimada, **no**
   una cantidad recomendada de compra.

El código de conexión entre base de datos y ML está en
`service/pipeline_service.py`. Las estructuras ML están en
`ml/src/schema.py`. Los modelos existentes generados en sesiones anteriores
no deben usarse para validar la precisión de un modelo nuevo.

## Pendiente para Release 2

- La API exige sesión y membresía explícita; solo administrador y
  superadministrador del negocio pueden encolar y consultar entrenamientos.
- Reconstruir ventas diarias incluyendo cero ventas cuando el negocio estuvo
  abierto, con datos fiables de existencias y días de cierre.
- Medir MAE sin fuga de información, comparar contra una referencia simple y
  verificar el desempeño con datos de distintos negocios.
- Medir con carga el objetivo de 5 segundos; el entrenamiento ya no se realiza
  dentro de la solicitud HTTP. Los trabajos tienen lease y heartbeat para
  coordinar réplicas y recuperar procesos abandonados, pero todavía falta
  validar varias réplicas bajo carga real.
- Publicar una versión coherente del conjunto de modelos del negocio: hoy se
  reemplaza cada artefacto por producto de forma atómica, pero no todo el lote.
- Versionar modelos, definir vencimiento/reentrenamiento y calcular la
  recomendación con demanda, stock, horizonte y umbral acordado.

Véase [matriz de requisitos](../docs/requisitos.md).
