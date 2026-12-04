from datetime import date, timedelta

import joblib
import pandas as pd
import pytest

from ml.src.schema import (
    DatosEntrenamiento,
    HorizontePrediccion,
    SolicitudPrediccion,
    VentaHistorica,
)
from ml.src import train
from ml.src import predict
from ml.src.contract import ARTIFACT_CONTRACT_VERSION


def test_failed_training_preserves_previous_artifact(tmp_path, monkeypatch):
    monkeypatch.setattr(train, "MODELS_DIR", tmp_path)
    previous = tmp_path / "modelo_1_2.joblib"
    joblib.dump({"tipo": "fallback_suavizado", "valor_promedio": 9}, previous)
    datos = DatosEntrenamiento(
        negocio_id="1",
        ventas=[
            VentaHistorica(
                negocio_id="1", producto_id="2",
                fecha=date(2026, 1, 1) + timedelta(days=n),
                cantidad_vendida=2, estado_operativo="abierto",
            ) for n in range(10)
        ],
    )

    def failing_dump(value, path):
        with open(path, "wb") as archivo:
            archivo.write(b"incompleto")
        raise OSError("disco no disponible")

    monkeypatch.setattr(train.joblib, "dump", failing_dump)
    with pytest.raises(OSError, match="disco no disponible"):
        train.entrenar_modelo(datos)
    assert joblib.load(previous)["valor_promedio"] == 9
    assert list(tmp_path.glob(".entrenamiento-*")) == []


def test_legacy_random_forest_returns_safe_result_without_predicting(monkeypatch):
    class LegacyModel:
        n_features_in_ = 10

        def predict(self, _):
            raise AssertionError("No se debe invocar un artefacto incompatible")

    monkeypatch.setattr(
        predict,
        "_cargar_artefacto",
        lambda *_: {"tipo": "random_forest", "modelo": LegacyModel()},
    )
    resultado = predict.predecir(
        SolicitudPrediccion(
            negocio_id="1",
            producto_id="2",
            horizonte_dias=HorizontePrediccion.quince_dias,
        ),
        pd.DataFrame({
            "fecha": [pd.Timestamp("2026-01-01")],
            "cantidad_vendida": [2],
        }),
    )

    assert resultado.confianza == "sin_datos"
    assert resultado.metodo_usado == "ninguno"


def test_registered_current_fallback_artifact_can_predict(tmp_path):
    path = tmp_path / "modelo.joblib"
    joblib.dump(
        {
            "tipo": "fallback_suavizado",
            "valor_promedio": 3,
            "contrato_version": ARTIFACT_CONTRACT_VERSION,
        },
        path,
    )
    resultado = predict.predecir(
        SolicitudPrediccion(
            negocio_id="1",
            producto_id="2",
            horizonte_dias=HorizontePrediccion.quince_dias,
        ),
        pd.DataFrame({
            "fecha": [pd.Timestamp("2026-01-01")],
            "cantidad_vendida": [2],
        }),
        path,
    )

    assert resultado.cantidad_estimada == 45
    assert resultado.metodo_usado == "fallback_suavizado"
