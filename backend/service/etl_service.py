from datetime import date
from decimal import Decimal, InvalidOperation

import pandas as pd

COLUMNAS_ESPERADAS = {"fecha", "producto", "cantidad", "precio_unitario"}
PRECIO_MAXIMO = Decimal("99999999.99")


def validar_columnas(df: pd.DataFrame):
    faltantes = COLUMNAS_ESPERADAS - set(df.columns.str.lower().str.strip())
    if faltantes:
        raise ValueError(f"Faltan columnas requeridas: {faltantes}")


def limpiar_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.columns = df.columns.str.lower().str.strip()
    validar_columnas(df)
    if df.columns.duplicated().any():
        raise ValueError("El archivo contiene nombres de columnas duplicados")
    df = df.dropna(how="all").copy()
    df["fecha"] = pd.to_datetime(df["fecha"], errors="coerce")
    df["cantidad"] = pd.to_numeric(df["cantidad"], errors="coerce")
    df["precio_unitario"] = df["precio_unitario"].map(_convertir_precio)
    invalidas = (
        df[["fecha", "producto", "cantidad", "precio_unitario"]].isna().any(axis=1)
        | (df["cantidad"] <= 0)
        | (df["cantidad"] % 1 != 0)
        | (df["fecha"].dt.date > date.today())
        | (df["producto"].astype(str).str.strip() == "")
    )
    if invalidas.any():
        raise ValueError(f"El archivo tiene {int(invalidas.sum())} filas inválidas")
    if df.empty:
        raise ValueError("El archivo no contiene ventas")
    return df


def _convertir_precio(valor) -> Decimal | None:
    """Convierte importes sin pasar por float y devuelve None si son inválidos."""
    if pd.isna(valor):
        return None
    try:
        precio = Decimal(str(valor).strip())
    except (InvalidOperation, ValueError):
        return None
    if (
        not precio.is_finite()
        or precio < 0
        or precio > PRECIO_MAXIMO
        or precio.as_tuple().exponent < -2
    ):
        return None
    return precio
