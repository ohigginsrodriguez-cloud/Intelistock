"""Evaluación temporal de métodos de pronóstico sobre observaciones operativas.

Método (docs/ml/EVALUATION.md):

- Se trabaja con la serie de **observaciones operativas** de un producto (días
  abiertos dentro de cobertura confirmada), ordenada en el tiempo.
- Backtest con origen móvil: para cada origen se entrena solo con el pasado y
  se pronostican las siguientes ``HORIZONTE`` observaciones (multi-paso, como
  usa la aplicación), sin mezclar futuro y pasado.
- Métricas: MAE diario, WAPE (si el total real es mayor que cero) y sesgo
  (promedio de pronóstico − real). No se usa MAPE porque las ventas suelen
  tener ceros.
- El método elegido es el de menor MAE; Random Forest solo se elige si mejora
  a las líneas base.
"""

from collections.abc import Callable

import numpy as np
import pandas as pd

HORIZONTE = 15
ORIGENES = 3
MINIMO_ENTRENAMIENTO = 20


def pronostico_media_movil(historia: np.ndarray, pasos: int, ventana: int = 7) -> np.ndarray:
    if len(historia) == 0:
        return np.zeros(pasos)
    return np.full(pasos, float(np.mean(historia[-ventana:])))


def pronostico_ingenuo_estacional(
    historia: np.ndarray, pasos: int, periodo: int = 7
) -> np.ndarray:
    """Repite las últimas ``periodo`` observaciones (patrón semanal aproximado)."""
    if len(historia) < periodo:
        return pronostico_media_movil(historia, pasos)
    ciclo = historia[-periodo:]
    return np.array([float(ciclo[paso % periodo]) for paso in range(pasos)])


def metricas(real: np.ndarray, pronostico: np.ndarray) -> dict:
    errores = pronostico - real
    total_real = float(np.sum(real))
    return {
        "mae": float(np.mean(np.abs(errores))),
        "wape": float(np.sum(np.abs(errores)) / total_real) if total_real > 0 else None,
        "sesgo": float(np.mean(errores)),
    }


def backtest(
    serie: pd.DataFrame,
    metodos: dict[str, Callable[[pd.DataFrame, int], np.ndarray]],
    horizonte: int = HORIZONTE,
    origenes: int = ORIGENES,
) -> dict | None:
    """Evalúa cada método; ``serie`` debe estar ordenada por fecha.

    Devuelve ``None`` si no hay suficientes observaciones para al menos un
    origen con ``MINIMO_ENTRENAMIENTO`` observaciones previas.
    """
    n = len(serie)
    cortes = [
        n - horizonte * (k + 1)
        for k in range(origenes)
        if n - horizonte * (k + 1) >= MINIMO_ENTRENAMIENTO
    ]
    if not cortes:
        return None
    resultados = {}
    for nombre, metodo in metodos.items():
        reales, pronosticos = [], []
        for corte in sorted(cortes):
            entrenamiento = serie.iloc[:corte]
            prueba = serie.iloc[corte:corte + horizonte]
            pronostico = np.clip(metodo(entrenamiento, len(prueba)), 0, None)
            reales.append(prueba["cantidad_vendida"].to_numpy(dtype=float))
            pronosticos.append(pronostico)
        resultados[nombre] = metricas(np.concatenate(reales), np.concatenate(pronosticos))
    return {
        "horizonte": horizonte,
        "origenes": len(cortes),
        "metodos": resultados,
    }
