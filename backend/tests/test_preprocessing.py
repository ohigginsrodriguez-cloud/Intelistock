from datetime import date, timedelta

from ml.src.preprocessing import construir_dataset
from ml.src.schema import DatosEntrenamiento, VentaHistorica


def test_rolling_average_never_uses_current_sale():
    ventas = [
        VentaHistorica(
            negocio_id="1", producto_id="1",
            fecha=date(2026, 9, 1) + timedelta(days=i),
            cantidad_vendida=cantidad,
        )
        for i, cantidad in enumerate([2, 4, 100])
    ]
    df = construir_dataset(
        DatosEntrenamiento(negocio_id="1", ventas=ventas, movimientos_stock=[])
    )
    assert df["media_movil_7"].iloc[1] == 2
    assert df["media_movil_7"].iloc[2] == 3
