# Evaluación y selección de métodos

Implementación: `backend/ml/src/evaluation.py` y `train.py`.

## Backtest

- Serie de observaciones operativas del producto, ordenada en el tiempo.
- Hasta 3 orígenes móviles; en cada uno se entrena solo con el pasado (mínimo 20
  observaciones) y se pronostican las 15 siguientes **de forma multipaso**
  (Random Forest recursivo), igual que en la aplicación.
- Nunca división aleatoria.

## Métricas

| Métrica | Definición | Nota |
| --- | --- | --- |
| MAE | promedio de \|pronóstico − real\| por día | criterio de selección |
| WAPE | Σ\|error\| / Σ real | `null` si el total real es 0 |
| Sesgo | promedio de (pronóstico − real) | positivo = sobreestima |

No se usa MAPE: con días de cero ventas es indefinido o engañoso.

## Candidatos y selección

| Método | Descripción |
| --- | --- |
| `media_movil` | promedio de las últimas 7 observaciones |
| `ingenuo_estacional` | repite las últimas 7 observaciones |
| `random_forest` | 8 variables; 200 árboles, profundidad 8, hoja mínima 3, semilla 42 |

Se publica el de menor MAE. Si no hay datos para un backtest, se usa la media
móvil (sin evidencia no se asume que un modelo complejo sea mejor). Con menos de
20 observaciones, `fallback_suavizado` (α = 0.3).

El artefacto guarda el método, las métricas de todos los candidatos, el
horizonte y el número de orígenes; la interfaz muestra «error promedio en
pruebas» del método elegido en «Detalles del cálculo».

## Suficiencia de historial (no es confianza)

| Etiqueta | Observaciones |
| --- | --- |
| Limitada | < 20 |
| Moderada | 20–44 |
| Amplia | ≥ 45 |

El campo de API `confianza` se conserva solo por compatibilidad y refleja lo
mismo; la interfaz no lo muestra.

## Pruebas

`tests/test_refactor_api.py`: el backtest elige la línea base cuando el
candidato no mejora, las métricas no dividen entre cero y el entrenamiento guarda
la evaluación y predice con el método elegido.
