"""
Puente entre Postgres (ventas, calendario operativo y cobertura histórica)
y el modulo ml/ (que trabaja con los schemas VentaHistorica, etc.)

Este archivo NO modifica nada de backend/ml/src/ -- solo arma los objetos
que ese modulo espera, a partir de datos reales de la base de datos.
"""

from datetime import date

from sqlalchemy import func
from sqlalchemy.orm import Session

from ml.src.predict import predecir as ml_predecir
from ml.src.preprocessing import construir_dataset, puede_entrenar
from ml.src.schema import (
    DatosEntrenamiento,
    ResultadoPrediccion,
    SolicitudPrediccion,
    UnidadHorizonte,
    VentaHistorica,
)
from models.db_models import (
    CalendarioOperativo,
    CoberturaHistorica,
    Producto,
    Venta,
    VentaDetalle,
)
from service.artefactos_service import obtener_ruta_activa


def _fecha_de_fila(fila) -> date:
    return (
        fila.fecha
        if isinstance(fila.fecha, date)
        else date.fromisoformat(fila.fecha)
    )


def _fechas_operativas_con_cobertura(
    negocio_id: int, db: Session
) -> list[CalendarioOperativo]:
    """Devuelve fechas que pueden representar demanda observada.

    Una confirmación de cobertura no infiere horarios: solo habilita fechas que
    también se registraron explícitamente como abiertas o de horario reducido.
    """
    coberturas = (
        db.query(CoberturaHistorica)
        .filter(
            CoberturaHistorica.negocio_id == negocio_id,
            CoberturaHistorica.estado == "confirmada",
        )
        .all()
    )
    if not coberturas:
        return []

    calendario = (
        db.query(CalendarioOperativo)
        .filter(
            CalendarioOperativo.negocio_id == negocio_id,
            CalendarioOperativo.estado.in_(("abierto", "horario_reducido")),
        )
        .order_by(CalendarioOperativo.fecha)
        .all()
    )
    return [
        registro
        for registro in calendario
        if any(
            cobertura.fecha_desde <= registro.fecha <= cobertura.fecha_hasta
            for cobertura in coberturas
        )
    ]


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
        .filter(
            Venta.negocio_id == negocio_id,
            Venta.estado == "vigente",
            Producto.negocio_id == negocio_id,
        )
        .group_by(VentaDetalle.producto_id, func.date(Venta.fecha_hora))
        .all()
    )
    if not filas:
        return []

    fechas_operativas = _fechas_operativas_con_cobertura(negocio_id, db)
    if not fechas_operativas:
        return []

    ventas_por_producto_fecha = {
        (fila.producto_id, _fecha_de_fila(fila)): int(fila.cantidad_vendida)
        for fila in filas
    }
    producto_ids = sorted({fila.producto_id for fila in filas})

    return [
        VentaHistorica(
            negocio_id=str(negocio_id),
            producto_id=str(producto_id),
            fecha=registro.fecha,
            cantidad_vendida=ventas_por_producto_fecha.get(
                (producto_id, registro.fecha), 0
            ),
            estado_operativo=registro.estado,
            minutos_operativos=registro.minutos_operativos,
        )
        for producto_id in producto_ids
        for registro in fechas_operativas
    ]


def construir_datos_entrenamiento(negocio_id: int, db: Session) -> DatosEntrenamiento:
    return DatosEntrenamiento(
        negocio_id=str(negocio_id),
        ventas=_obtener_ventas_diarias(negocio_id, db),
    )


def validar_historico(negocio_id: int, db: Session) -> dict:
    datos = construir_datos_entrenamiento(negocio_id, db)
    return puede_entrenar(datos)


def predecir_producto(
    negocio_id: int,
    producto_id: int,
    horizonte_dias: str,
    unidad_horizonte: str,
    db: Session,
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
        unidad_horizonte=unidad_horizonte,
    )

    if ultimos_datos.empty:
        return ResultadoPrediccion(
            producto_id=str(producto_id),
            horizonte_dias=int(horizonte_dias),
            unidad_horizonte=solicitud.unidad_horizonte,
            cantidad_estimada=0.0,
            confianza="sin_datos",
            metodo_usado="ninguno",
        )

    fechas_objetivo = None
    if solicitud.unidad_horizonte == UnidadHorizonte.operativo:
        fecha_base = max(
            date.today(),
            ultimos_datos["fecha"].iloc[-1].date(),
        )
        fechas_objetivo = [
            registro.fecha
            for registro in db.query(CalendarioOperativo).filter(
                CalendarioOperativo.negocio_id == negocio_id,
                CalendarioOperativo.fecha > fecha_base,
                CalendarioOperativo.estado.in_(("abierto", "horario_reducido")),
            ).order_by(CalendarioOperativo.fecha).limit(int(horizonte_dias)).all()
        ]

    artifact_path = obtener_ruta_activa(db, negocio_id, producto_id)
    return ml_predecir(
        solicitud,
        ultimos_datos,
        artifact_path,
        fechas_objetivo=fechas_objetivo,
    )
