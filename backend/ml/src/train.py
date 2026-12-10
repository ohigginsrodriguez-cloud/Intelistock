"""Entrenamiento por producto con selección del método basada en evidencia.

- Con menos de ``UMBRAL_FALLBACK`` observaciones operativas se usa un
  suavizado exponencial simple (no hay datos para evaluar).
- Con más observaciones se comparan, con backtest multi-paso
  (``ml.src.evaluation``), Random Forest contra dos líneas base: media móvil
  de 7 observaciones e ingenuo estacional. Se guarda el método con menor MAE.
- Si no hay suficientes observaciones para un backtest, se usa la media móvil:
  sin evidencia, no se asume que un modelo complejo sea mejor.

Los lags son de **observaciones operativas** (días abiertos y cubiertos), no
de días calendario: ``venta_lag_7`` es la séptima observación anterior.
"""

import os
import tempfile
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor

from ml.src.contract import (
    ARTIFACT_CONTRACT_VERSION,
    FEATURES,
    MODELS_DIR,
    TARGET,
)
from ml.src.evaluation import (
    backtest,
    pronostico_ingenuo_estacional,
    pronostico_media_movil,
)
from ml.src.predict import pronostico_recursivo
from ml.src.preprocessing import (
    construir_dataset,
    contar_registros_por_producto,
)
from ml.src.schema import DatosEntrenamiento

UMBRAL_FALLBACK = 20
UMBRAL_HISTORIAL_AMPLIO = 45
PARAMETROS_RF = {
    "n_estimators": 200,
    "max_depth": 8,
    "min_samples_leaf": 3,
    "random_state": 42,
}


def suficiencia_historial(n_registros: int) -> str:
    """Cantidad de historial, **no** confianza estadística del pronóstico."""
    if n_registros < UMBRAL_FALLBACK:
        return "limitada"
    if n_registros < UMBRAL_HISTORIAL_AMPLIO:
        return "moderada"
    return "amplia"


def _entrenar_fallback(serie_ventas: pd.Series) -> dict:
    """Suavizado exponencial simple: promedio ponderado dando más peso a lo reciente."""
    valores = serie_ventas.dropna().values
    if len(valores) == 0:
        return {"tipo": "fallback_suavizado", "valor_promedio": 0.0}

    alpha = 0.3
    nivel = valores[0]
    for v in valores[1:]:
        nivel = alpha * v + (1 - alpha) * nivel

    return {"tipo": "fallback_suavizado", "valor_promedio": float(nivel)}


def _ajustar_rf(df: pd.DataFrame, n_estimators: int | None = None) -> RandomForestRegressor | None:
    completos = df.dropna(subset=FEATURES + [TARGET])
    if len(completos) < 5:
        return None
    parametros = dict(PARAMETROS_RF)
    if n_estimators is not None:
        parametros["n_estimators"] = n_estimators
    modelo = RandomForestRegressor(**parametros)
    modelo.fit(completos[FEATURES], completos[TARGET])
    return modelo


def _metodos_candidatos(serie: pd.DataFrame) -> dict:
    def random_forest(entrenamiento: pd.DataFrame, pasos: int) -> np.ndarray:
        modelo = _ajustar_rf(entrenamiento, n_estimators=100)
        if modelo is None:
            return pronostico_media_movil(entrenamiento[TARGET].to_numpy(dtype=float), pasos)
        fechas = serie["fecha"].iloc[len(entrenamiento):len(entrenamiento) + pasos].tolist()
        return np.array(pronostico_recursivo(modelo, entrenamiento, fechas))

    return {
        "random_forest": random_forest,
        "media_movil": lambda entrenamiento, pasos: pronostico_media_movil(
            entrenamiento[TARGET].to_numpy(dtype=float), pasos
        ),
        "ingenuo_estacional": lambda entrenamiento, pasos: pronostico_ingenuo_estacional(
            entrenamiento[TARGET].to_numpy(dtype=float), pasos
        ),
    }


def _entrenar_con_evaluacion(df_producto: pd.DataFrame) -> dict:
    serie = df_producto.sort_values("fecha").reset_index(drop=True)
    evaluacion = backtest(serie, _metodos_candidatos(serie))
    if evaluacion is None:
        elegido = "media_movil"
    else:
        elegido = min(
            evaluacion["metodos"], key=lambda nombre: evaluacion["metodos"][nombre]["mae"]
        )
    valores = serie[TARGET].to_numpy(dtype=float)
    artefacto: dict = {"tipo": elegido, "evaluacion": evaluacion}
    if elegido == "random_forest":
        modelo = _ajustar_rf(serie)
        if modelo is None:
            elegido = "media_movil"
            artefacto["tipo"] = elegido
        else:
            artefacto["modelo"] = modelo
    if elegido in ("media_movil", "ingenuo_estacional"):
        artefacto["ultimos_valores"] = [float(v) for v in valores[-7:]]
    if evaluacion is not None:
        artefacto["mae_promedio"] = evaluacion["metodos"][elegido]["mae"]
    return artefacto


def entrenar_modelo(
    datos: DatosEntrenamiento, output_dir: Path | None = None
) -> dict:
    df = construir_dataset(datos)
    conteo = contar_registros_por_producto(df)

    resumen = {}
    destino = output_dir or MODELS_DIR
    destino.mkdir(parents=True, exist_ok=True)

    for producto_id, n_registros in conteo.items():
        df_producto = df[df["producto_id"] == producto_id]

        if n_registros < UMBRAL_FALLBACK:
            resultado = _entrenar_fallback(df_producto[TARGET])
        else:
            resultado = _entrenar_con_evaluacion(df_producto)
        resultado["contrato_version"] = ARTIFACT_CONTRACT_VERSION
        resultado["n_registros"] = int(n_registros)

        path_archivo = destino / f"modelo_{datos.negocio_id}_{producto_id}.joblib"
        # El lector solo ve el artefacto completo; un fallo conserva el modelo anterior.
        descriptor, temporal = tempfile.mkstemp(
            dir=destino, prefix=".entrenamiento-", suffix=".joblib"
        )
        os.close(descriptor)
        try:
            joblib.dump(resultado, temporal)
            # Durable antes de publicarse: la base solo lo referencia tras el commit.
            with open(temporal, "rb") as archivo:
                os.fsync(archivo.fileno())
            os.replace(temporal, path_archivo)
        finally:
            Path(temporal).unlink(missing_ok=True)

        evaluacion = resultado.get("evaluacion")
        resumen[producto_id] = {
            "n_registros": n_registros,
            "suficiencia_historial": suficiencia_historial(n_registros),
            "metodo": resultado["tipo"],
            "mae": resultado.get("mae_promedio"),
            "evaluacion": evaluacion,
            "path": str(path_archivo),
        }

    return resumen
