import pandas as pd

from ml.src.schema import DatosEntrenamiento


def construir_dataset(datos: DatosEntrenamiento) -> pd.DataFrame:
    """Genera features de ventas sin inferir disponibilidad de inventario."""
    ventas_df = pd.DataFrame([v.model_dump() for v in datos.ventas])
    if ventas_df.empty:
        return pd.DataFrame(
            columns=[
                "producto_id",
                "fecha",
                "cantidad_vendida",
                "estado_operativo",
                "minutos_operativos",
                "dia_semana",
                "dia_mes",
                "mes",
                "es_fin_semana",
                "venta_lag_1",
                "venta_lag_7",
                "venta_lag_14",
                "media_movil_7",
            ]
        )
    ventas_df["fecha"] = pd.to_datetime(ventas_df["fecha"])

    # Solo el calendario explícito habilita un día para representar demanda.
    # ``sin_dato`` no es un cero y no debe entrar a lags ni medias móviles.
    df = ventas_df[
        ventas_df["estado_operativo"].isin(["abierto", "horario_reducido"])
    ].copy()

    # Features de calendario
    df["dia_semana"] = df["fecha"].dt.dayofweek
    df["dia_mes"] = df["fecha"].dt.day
    df["mes"] = df["fecha"].dt.month
    df["es_fin_semana"] = df["dia_semana"].isin([5, 6]).astype(int)

    # Features de rezago (lag) por producto: venta de días anteriores
    df = df.sort_values(["producto_id", "fecha"])
    for lag in [1, 7, 14]:
        df[f"venta_lag_{lag}"] = df.groupby("producto_id")["cantidad_vendida"].shift(
            lag
        )

    # Media móvil de ventas (tendencia reciente)
    df["media_movil_7"] = df.groupby("producto_id")["cantidad_vendida"].transform(
        lambda x: x.shift(1).rolling(window=7, min_periods=1).mean()
    )

    return df


def contar_registros_por_producto(df: pd.DataFrame) -> dict:
    """Cuenta cuántas filas de venta tiene cada producto, para decidir
    en train.py si usa Random Forest o fallback."""
    return df.groupby("producto_id")["fecha"].count().to_dict()


MINIMO_DIAS_HISTORIAL = 30
RECOMENDADO_DIAS_HISTORIAL = 90


def puede_entrenar(datos: "DatosEntrenamiento") -> dict:
    """Valida si un negocio tiene suficiente historial para entrenar.
    Se debe llamar ANTES de invocar entrenar_modelo()."""
    if not datos.ventas:
        return {
            "puede_entrenar": False,
            "razon": "No hay ventas registradas.",
            "dias_historial": 0,
        }

    fechas_por_producto = {}
    for venta in datos.ventas:
        if venta.estado_operativo not in ("abierto", "horario_reducido"):
            continue
        fechas_por_producto.setdefault(venta.producto_id, set()).add(venta.fecha)
    dias_historial = max(
        (len(fechas) for fechas in fechas_por_producto.values()),
        default=0,
    )

    if dias_historial < MINIMO_DIAS_HISTORIAL:
        return {
            "puede_entrenar": False,
            "razon": (
                f"Se requieren al menos {MINIMO_DIAS_HISTORIAL} días operativos "
                f"elegibles para un producto; solo hay {dias_historial}."
            ),
            "dias_historial": dias_historial,
        }

    advertencia = None
    if dias_historial < RECOMENDADO_DIAS_HISTORIAL:
        advertencia = (
            f"Tienes {dias_historial} días operativos elegibles. "
            f"Se recomiendan {RECOMENDADO_DIAS_HISTORIAL} para mayor precisión."
        )

    return {
        "puede_entrenar": True,
        "razon": None,
        "advertencia": advertencia,
        "dias_historial": dias_historial,
    }
