"""
Puente entre Postgres (ventas, calendario operativo y cobertura histórica)
y el modulo ml/ (que trabaja con los schemas VentaHistorica, etc.)

Este archivo NO modifica nada de backend/ml/src/ -- solo arma los objetos
que ese modulo espera, a partir de datos reales de la base de datos.
"""

import logging
from datetime import date, timedelta

from sqlalchemy import func
from sqlalchemy.orm import Session

from ml.src.predict import predecir as ml_predecir
from ml.src.preprocessing import (
    MINIMO_DIAS_HISTORIAL,
    RECOMENDADO_DIAS_HISTORIAL,
    construir_dataset,
    puede_entrenar,
)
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
from service.artefactos_service import obtener_ruta_activa, obtener_rutas_activas

logger = logging.getLogger(__name__)

# No existe una regla de negocio sobre el número mínimo de productos para
# predecir. Se reporta 1 como el mínimo operativo razonable (al menos un
# producto activo) sin inventar una validación que el dominio no exige.
MINIMO_PRODUCTOS = 1
HORIZONTE_OPERATIVO_REQUERIDO = 15
DIAS_FUTUROS_CALENDARIO = 30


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


def _productos_entrenables(datos: DatosEntrenamiento) -> int:
    """Cuenta productos con al menos un día operativo elegible."""
    return len({
        venta.producto_id
        for venta in datos.ventas
        if venta.estado_operativo in ("abierto", "horario_reducido")
    })


def _calendario_futuro(negocio_id: int, db: Session) -> list[date]:
    hoy = date.today()
    registros = (
        db.query(CalendarioOperativo.fecha)
        .filter(
            CalendarioOperativo.negocio_id == negocio_id,
            CalendarioOperativo.fecha > hoy,
            CalendarioOperativo.estado.in_(("abierto", "horario_reducido")),
        )
        .order_by(CalendarioOperativo.fecha)
        .all()
    )
    return [registro.fecha for registro in registros]


def validar_historico(negocio_id: int, db: Session) -> dict:
    """Diagnóstico previo: historial, cobertura y calendario futuro.

    Conserva las claves históricas de ``puede_entrenar`` y agrega datos
    accionables para explicar por qué una predicción no puede calcularse.
    """
    datos = construir_datos_entrenamiento(negocio_id, db)
    validacion = puede_entrenar(datos)
    validacion.setdefault("advertencia", None)

    productos_activos = (
        db.query(func.count(Producto.producto_id))
        .filter(
            Producto.negocio_id == negocio_id,
            Producto.activo.is_(True),
        )
        .scalar()
        or 0
    )
    productos_entrenables = _productos_entrenables(datos)

    cobertura_confirmada = bool(
        db.query(CoberturaHistorica.cobertura_id)
        .filter(
            CoberturaHistorica.negocio_id == negocio_id,
            CoberturaHistorica.estado == "confirmada",
        )
        .first()
    )

    hoy = date.today()
    fechas_futuras_operativas = (
        db.query(func.count(CalendarioOperativo.calendario_operativo_id))
        .filter(
            CalendarioOperativo.negocio_id == negocio_id,
            CalendarioOperativo.fecha > hoy,
            CalendarioOperativo.fecha <= hoy + timedelta(days=DIAS_FUTUROS_CALENDARIO),
            CalendarioOperativo.estado.in_(("abierto", "horario_reducido")),
        )
        .scalar()
        or 0
    )
    dias_historial = validacion["dias_historial"]

    motivos = []
    if productos_activos == 0:
        motivos.append("No hay productos activos.")
    if not validacion["puede_entrenar"]:
        motivos.append(
            f"Se requieren {MINIMO_DIAS_HISTORIAL} días de historial con "
            f"calendario operativo; hay {dias_historial}."
        )
    if not cobertura_confirmada:
        motivos.append("Confirma la cobertura histórica del negocio.")
    if fechas_futuras_operativas < HORIZONTE_OPERATIVO_REQUERIDO:
        motivos.append(
            "Faltan fechas futuras en Calendario operativo para el horizonte "
            f"de {HORIZONTE_OPERATIVO_REQUERIDO} días "
            f"(hay {fechas_futuras_operativas} de "
            f"{HORIZONTE_OPERATIVO_REQUERIDO})."
        )

    return {
        **validacion,
        "productos_activos": productos_activos,
        "productos_entrenables": productos_entrenables,
        "minimo_productos": MINIMO_PRODUCTOS,
        "dias_minimo": MINIMO_DIAS_HISTORIAL,
        "dias_recomendado": RECOMENDADO_DIAS_HISTORIAL,
        "cobertura_confirmada": cobertura_confirmada,
        "fechas_futuras_operativas": fechas_futuras_operativas,
        "fechas_futuras_requeridas": HORIZONTE_OPERATIVO_REQUERIDO,
        "puede_predecir_operativo": (
            fechas_futuras_operativas >= HORIZONTE_OPERATIVO_REQUERIDO
        ),
        "motivos": motivos,
    }


def _predecir_con_dataset(
    negocio_id: int,
    producto_id: int,
    horizonte_dias: str,
    unidad_horizonte: str,
    db: Session,
    df_procesado,
    *,
    calendario_futuro: list[date] | None = None,
    rutas_por_producto: dict[int, object] | None = None,
) -> ResultadoPrediccion:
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
        if calendario_futuro is None:
            fechas_objetivo = [
                registro.fecha
                for registro in db.query(CalendarioOperativo).filter(
                    CalendarioOperativo.negocio_id == negocio_id,
                    CalendarioOperativo.fecha > fecha_base,
                    CalendarioOperativo.estado.in_(
                        ("abierto", "horario_reducido")
                    ),
                ).order_by(CalendarioOperativo.fecha).limit(
                    int(horizonte_dias)
                ).all()
            ]
        else:
            fechas_objetivo = [
                fecha
                for fecha in calendario_futuro
                if fecha > fecha_base
            ][: int(horizonte_dias)]

    if rutas_por_producto is None:
        artifact_path = obtener_ruta_activa(db, negocio_id, producto_id)
    else:
        artifact_path = rutas_por_producto.get(producto_id)

    return ml_predecir(
        solicitud,
        ultimos_datos,
        artifact_path,
        fechas_objetivo=fechas_objetivo,
    )


def predecir_producto(
    negocio_id: int,
    producto_id: int,
    horizonte_dias: str,
    unidad_horizonte: str,
    db: Session,
    *,
    datos: DatosEntrenamiento | None = None,
    df_procesado=None,
    calendario_futuro: list[date] | None = None,
    rutas_por_producto: dict[int, object] | None = None,
) -> ResultadoPrediccion:
    if datos is None:
        datos = construir_datos_entrenamiento(negocio_id, db)
    if df_procesado is None:
        df_procesado = construir_dataset(datos)

    return _predecir_con_dataset(
        negocio_id,
        producto_id,
        horizonte_dias,
        unidad_horizonte,
        db,
        df_procesado,
        calendario_futuro=calendario_futuro,
        rutas_por_producto=rutas_por_producto,
    )


def _motivo_sin_prediccion(df_procesado, producto_id: int, resultado) -> str | None:
    if resultado.confianza != "sin_datos":
        return None
    if df_procesado[df_procesado["producto_id"] == str(producto_id)].empty:
        return "El producto no tiene días operativos elegibles en el histórico."
    return "No hay modelo entrenado compatible o faltan fechas operativas."


def predecir_todos(
    negocio_id: int,
    horizonte_dias: str,
    unidad_horizonte: str,
    limit: int,
    db: Session,
) -> dict:
    """Predice hasta ``limit`` productos activos con una sola carga de datos."""
    filtro_activos = (
        Producto.negocio_id == negocio_id,
        Producto.activo.is_(True),
    )
    total = (
        db.query(func.count(Producto.producto_id))
        .filter(*filtro_activos)
        .scalar()
    ) or 0
    productos = (
        db.query(Producto)
        .filter(*filtro_activos)
        .order_by(Producto.producto_id)
        .limit(limit)
        .all()
    )

    datos = construir_datos_entrenamiento(negocio_id, db)
    df_procesado = construir_dataset(datos)

    calendario_futuro = None
    if unidad_horizonte == "operativo":
        calendario_futuro = _calendario_futuro(negocio_id, db)

    rutas_por_producto = obtener_rutas_activas(db, negocio_id)

    resultados = []
    for producto in productos:
        try:
            resultado = predecir_producto(
                negocio_id,
                producto.producto_id,
                horizonte_dias,
                unidad_horizonte,
                db,
                datos=datos,
                df_procesado=df_procesado,
                calendario_futuro=calendario_futuro,
                rutas_por_producto=rutas_por_producto,
            )
            motivo = _motivo_sin_prediccion(
                df_procesado, producto.producto_id, resultado
            )
            resultados.append(
                {
                    "producto_id": producto.producto_id,
                    "nombre": producto.nombre,
                    "stock_actual": producto.stock_actual,
                    "cantidad_estimada": resultado.cantidad_estimada,
                    "confianza": resultado.confianza,
                    "metodo_usado": resultado.metodo_usado,
                    "estado": "ok" if motivo is None else "sin_datos",
                    "motivo": motivo,
                }
            )
        except Exception:
            logger.exception(
                "Fallo al predecir producto %s del negocio %s; se devuelve "
                "estado de error sin interrumpir el catálogo.",
                producto.producto_id,
                negocio_id,
            )
            resultados.append(
                {
                    "producto_id": producto.producto_id,
                    "nombre": producto.nombre,
                    "stock_actual": producto.stock_actual,
                    "cantidad_estimada": 0.0,
                    "confianza": "sin_datos",
                    "metodo_usado": "ninguno",
                    "estado": "error",
                    "motivo": "No se pudo calcular la predicción para el producto.",
                }
            )

    resultados.sort(
        key=lambda fila: (-fila["cantidad_estimada"], fila["nombre"].casefold())
    )
    return {
        "total": total,
        "omitidos": total - len(resultados),
        "limit": limit,
        "resultados": resultados,
    }
