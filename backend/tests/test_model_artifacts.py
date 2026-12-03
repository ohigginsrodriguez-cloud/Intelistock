from datetime import date, timedelta

import joblib
import pytest

from ml.src.schema import DatosEntrenamiento, VentaHistorica
from ml.src import train


def test_failed_training_preserves_previous_artifact(tmp_path, monkeypatch):
    monkeypatch.setattr(train, "MODELS_DIR", tmp_path)
    previous = tmp_path / "modelo_1_2.joblib"
    joblib.dump({"tipo": "fallback_suavizado", "valor_promedio": 9}, previous)
    datos = DatosEntrenamiento(
        negocio_id="1", movimientos_stock=[],
        ventas=[
            VentaHistorica(
                negocio_id="1", producto_id="2",
                fecha=date(2026, 1, 1) + timedelta(days=n),
                cantidad_vendida=2,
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
