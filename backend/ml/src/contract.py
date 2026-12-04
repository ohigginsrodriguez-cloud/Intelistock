import os
from pathlib import Path


MODELS_DIR = Path(
    os.getenv("ML_MODELS_DIR", Path(__file__).resolve().parent.parent / "models")
)
ARTIFACT_CONTRACT_VERSION = "ventas-operativas-v1"
FEATURES = [
    "dia_semana",
    "dia_mes",
    "mes",
    "es_fin_semana",
    "venta_lag_1",
    "venta_lag_7",
    "venta_lag_14",
    "media_movil_7",
]
TARGET = "cantidad_vendida"
