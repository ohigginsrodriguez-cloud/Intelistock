"""
Puente entre Postgres (tablas ventas/venta_detalle/calendario_operativo)
y el modulo ml/ (que trabaja con los schemas VentaHistorica, etc.)

Este archivo NO modifica nada de backend/ml/src/ -- solo arma los objetos
que ese modulo espera, a partir de datos reales de la base de datos.
"""

from datetime import date

from sqlalchemy import func
from sqlalchemy.orm import Session

from models.db_models import CalendarioOperativo, Venta, VentaDetalle, Producto
from ml.src.schema import (
    VentaHistorica,
    DatosEntrenamiento,
    SolicitudPrediccion,
    ResultadoPrediccion,
)
from ml.src.preprocessing import puede_entrenar, construir_dataset
from ml.src.train import entrenar_modelo as ml_entrenar_modelo
from ml.src.predict import predecir as ml_predecir


def _obtener_ventas_diarias(negocio_id: int, db: Session) -> list[VentaHistorica]:
    """
    ventas + venta_detalle guardan una fila POR LINEA de ticket.
    El modulo ml/ espera una fila POR DIA POR PRODUCTO (cantidad_vendida ya sumada).
    Aqui se agrupa con SQL para no traer de mas.
    """
    filas = (
        db.query(
            VentaDetalle.producto_id,
            func.date(Venta.fecha_hora).label("fecha"),
            func.sum(VentaDetalle.cantidad).label("cantidad_vendida"),
        )
        .join(Venta, Venta.venta_id == VentaDetalle.venta_id)
        .join(Producto, Producto.producto_id == VentaDetalle.producto_id)
        .filter(Venta.negocio_id == negocio_id, Producto.negocio_id == negocio_id)
        .group_by(VentaDetalle.producto_id, func.date(Venta.fecha_hora))
        .all()
    )
    def fecha_de_fila(fila):
        return fila.fecha if isinstance(fila.fecha, date) else date.fromisoformat(fila.fecha)

    fechas = {fecha_de_fila(fila) for fila in filas}
    calendario = {
        registro.fecha: registro
        for registro in db.query(CalendarioOperativo).filter(
            CalendarioOperativo.negocio_id == negocio_id,
            CalendarioOperativo.fecha.in_(fechas),
        )
    } if fechas else {}

    return [
        VentaHistorica(
            negocio_id=str(negocio_id),
            producto_id=str(fila.producto_id),
            fecha=fecha_de_fila(fila),
            cantidad_vendida=int(fila.cantidad_vendida),
            estado_operativo=(
                calendario[fecha_de_fila(fila)].estado
                if fecha_de_fila(fila) in calendario else "sin_dato"
            ),
            minutos_operativos=(
                calendario[fecha_de_fila(fila)].minutos_operativos
                if fecha_de_fila(fila) in calendario else None
            ),
        )
        for fila in filas
    ]


def construir_datos_entrenamiento(negocio_id: int, db: Session) -> DatosEntrenamiento:
    return DatosEntrenamiento(
        negocio_id=str(negocio_id),
        ventas=_obtener_ventas_diarias(negocio_id, db),
        movimientos_stock=[],
    )


def validar_historico(negocio_id: int, db: Session) -> dict:
    datos = construir_datos_entrenamiento(negocio_id, db)
    return puede_entrenar(datos)


def entrenar_modelo(negocio_id: int, db: Session) -> dict:
    datos = construir_datos_entrenamiento(negocio_id, db)
    validacion = puede_entrenar(datos)
    if not validacion["puede_entrenar"]:
        raise ValueError(validacion["razon"])

    resumen = ml_entrenar_modelo(datos)
    return {"validacion": validacion, "resumen_entrenamiento": resumen}


def predecir_producto(
    negocio_id: int, producto_id: int, horizonte_dias: str, db: Session
) -> ResultadoPrediccion:
    datos = construir_datos_entrenamiento(negocio_id, db)
    df_procesado = construir_dataset(datos)

    ultimos_datos = df_procesado[
        df_procesado["producto_id"] == str(producto_id)
    ].sort_values("fecha")

    solicitud = SolicitudPrediccion(
        negocio_id=str(negocio_id),
        producto_id=str(producto_id),
        horizonte_dias=horizonte_dias,
    )

    if ultimos_datos.empty:
        return ResultadoPrediccion(
            producto_id=str(producto_id),
            horizonte_dias=int(horizonte_dias),
            cantidad_estimada=0.0,
            confianza="sin_datos",
            metodo_usado="ninguno",
        )

    return ml_predecir(solicitud, ultimos_datos)
