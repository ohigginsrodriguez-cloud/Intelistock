from datetime import date, timedelta
from pathlib import Path

import joblib
import pandas as pd

from ml.src.contract import ARTIFACT_CONTRACT_VERSION, FEATURES
from ml.src.schema import ResultadoPrediccion, SolicitudPrediccion


def _cargar_artefacto(path_archivo: Path | None) -> dict | None:
    if path_archivo is None or not path_archivo.exists():
        return None
    return joblib.load(path_archivo)


def _artefacto_compatible(artefacto: dict) -> bool:
    """Evita invocar modelos entrenados con features retiradas del contrato."""
    if artefacto.get("contrato_version") != ARTIFACT_CONTRACT_VERSION:
        return False
    if artefacto.get("tipo") != "random_forest":
        return True
    modelo = artefacto.get("modelo")
    nombres = getattr(modelo, "feature_names_in_", None)
    if nombres is not None:
        return list(nombres) == FEATURES
    return getattr(modelo, "n_features_in_", None) == len(FEATURES)


def _resultado_sin_datos(
    solicitud: SolicitudPrediccion, horizonte: int
) -> ResultadoPrediccion:
    return ResultadoPrediccion(
        producto_id=solicitud.producto_id,
        horizonte_dias=horizonte,
        unidad_horizonte=solicitud.unidad_horizonte,
        cantidad_estimada=0.0,
        confianza="sin_datos",
        metodo_usado="ninguno",
    )


def _construir_features_futuros(
    fecha_objetivo: date, ultimos_datos: pd.DataFrame
) -> pd.DataFrame:
    """Construye la fila de features para la fecha a predecir,
    usando los últimos datos históricos disponibles del producto."""
    fila = {
        "dia_semana": fecha_objetivo.weekday(),
        "dia_mes": fecha_objetivo.day,
        "mes": fecha_objetivo.month,
        "es_fin_semana": int(fecha_objetivo.weekday() in [5, 6]),
        "venta_lag_1": ultimos_datos["cantidad_vendida"].iloc[-1],
        "venta_lag_7": (
            ultimos_datos["cantidad_vendida"].iloc[-7]
            if len(ultimos_datos) >= 7
            else ultimos_datos["cantidad_vendida"].mean()
        ),
        "venta_lag_14": (
            ultimos_datos["cantidad_vendida"].iloc[-14]
            if len(ultimos_datos) >= 14
            else ultimos_datos["cantidad_vendida"].mean()
        ),
        "media_movil_7": ultimos_datos["cantidad_vendida"].tail(7).mean(),
    }
    return pd.DataFrame([fila])


def predecir(
    solicitud: SolicitudPrediccion,
    ultimos_datos: pd.DataFrame,
    artifact_path: Path | None = None,
    fechas_objetivo: list[date] | None = None,
) -> ResultadoPrediccion:
    """
    ultimos_datos: DataFrame ya procesado (salida de construir_dataset)
    con el histórico reciente del producto, ordenado por fecha.
    """
    horizonte = int(solicitud.horizonte_dias.value)
    if fechas_objetivo is not None and len(fechas_objetivo) != horizonte:
        return _resultado_sin_datos(solicitud, horizonte)
    artefacto = _cargar_artefacto(artifact_path)

    if artefacto is None or not _artefacto_compatible(artefacto):
        return _resultado_sin_datos(solicitud, horizonte)

    if artefacto["tipo"] == "fallback_suavizado":
        cantidad_estimada = artefacto["valor_promedio"] * horizonte
        confianza = "baja"
        metodo = "fallback_suavizado"

    else:  # random_forest
        modelo = artefacto["modelo"]
        predicciones_diarias = []
        datos_simulados = ultimos_datos.copy()

        # Predicción recursiva: predice día 1, lo usa como insumo para día 2, etc.
        fechas = fechas_objetivo or [
            datos_simulados["fecha"].iloc[-1] + timedelta(days=offset)
            for offset in range(1, horizonte + 1)
        ]
        for fecha_futura in fechas:
            X_futuro = _construir_features_futuros(fecha_futura, datos_simulados)
            pred_dia = max(0, modelo.predict(X_futuro)[0])  # no permitir negativos
            predicciones_diarias.append(pred_dia)

            nueva_fila = datos_simulados.iloc[-1].copy()
            nueva_fila["fecha"] = fecha_futura
            nueva_fila["cantidad_vendida"] = pred_dia
            datos_simulados = pd.concat(
                [datos_simulados, pd.DataFrame([nueva_fila])], ignore_index=True
            )

        cantidad_estimada = sum(predicciones_diarias)
        mae = artefacto.get("mae_promedio")
        if mae is None:
            confianza = "media"
        elif cantidad_estimada == 0:
            confianza = "alta" if mae == 0 else "media"
        else:
            confianza = (
                "alta" if mae < (cantidad_estimada / horizonte * 0.3) else "media"
            )
        metodo = "random_forest"

    return ResultadoPrediccion(
        producto_id=solicitud.producto_id,
        horizonte_dias=horizonte,
        unidad_horizonte=solicitud.unidad_horizonte,
        cantidad_estimada=round(cantidad_estimada, 2),
        confianza=confianza,
        metodo_usado=metodo,
    )
