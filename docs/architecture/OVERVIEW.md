# Arquitectura

Monolito modular (ADR 0001): una API FastAPI, un worker de predicciones, una
SPA React y PostgreSQL como única fuente de verdad.

```
Navegador ── Nginx/Caddy ──┬── SPA (React, TS)        frontend/
                           └── /api → FastAPI         backend/main.py
                                     │  routers → services → models (SQLAlchemy)
                                     ├── PostgreSQL   (datos, cola de trabajos, bitácora)
                                     └── volumen ml_models ← worker.py (entrena y publica)
```

| Documento | Tema |
| --- | --- |
| [FRONTEND.md](FRONTEND.md) | Capas, rutas, estado, dependencias |
| [BACKEND.md](BACKEND.md) | Routers, servicios, transacciones, autorización |
| [DATABASE.md](DATABASE.md) | Esquema, restricciones, migraciones |
| [../ml/FORECASTING.md](../ml/FORECASTING.md), [../ml/EVALUATION.md](../ml/EVALUATION.md) | Predicción |
| [ADR/](ADR/) | Decisiones |

## Límites de dominio

| Dominio | Backend | Frontend |
| --- | --- | --- |
| Identidad y sesiones | `routers/auth.py`, `service/auth_service.py`, `security/` | `features/auth`, `features/account` |
| Negocios y equipo | `routers/negocios.py`, `routers/auth.py` (integrantes) | `features/settings` |
| Calendario y calidad de datos | `routers/calendario.py`, `service/calendario_service.py` | `features/settings`, `features/imports` |
| Inventario | `routers/productos.py`, `routers/inventario.py`, `service/producto_service.py`, `inventario_service.py`, `ciclo_vida_service.py` | `features/inventory` |
| Ventas | `routers/ventas.py`, `service/ventas_service.py`, `ciclo_vida_service.py` | `features/sales` |
| Importaciones | `routers/importacion.py`, `service/importacion_ventas_service.py`, `etl_service.py` | `features/imports` |
| Tablero | `service/tablero_service.py` | `features/dashboard` |
| Predicción | `routers/prediccion.py`, `service/pipeline_service.py`, `ml/src/`, `worker.py` | `features/forecasting` |
| Plataforma | `routers/plataforma.py`, `service/plataforma_service.py` | `features/platform` |
