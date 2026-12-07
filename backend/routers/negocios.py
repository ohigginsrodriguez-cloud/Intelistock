from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from database import get_db
from models.db_models import (
    Almacen,
    CalendarioOperativo,
    CoberturaHistorica,
    Negocio,
    Producto,
    Venta,
)
from models.schemas import (
    AlertaStockOut,
    AlmacenCreate,
    AlmacenOut,
    CalendarioOperativoOut,
    CalendarioOperativoUpsert,
    CoberturaHistoricaConfirmacion,
    CoberturaHistoricaOut,
    NegocioOut,
)
from security.dependencies import (
    Identidad,
    exigir_permiso,
    identidad_actual,
    identidad_con_csrf,
)
from security.permissions import Permiso
from service.auditoria_service import registrar_evento

router = APIRouter(prefix="/negocios", tags=["negocios"])


@router.get(
    "/{negocio_id}/cobertura-historica",
    response_model=list[CoberturaHistoricaOut],
)
def consultar_cobertura_historica(
    negocio_id: int,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    return db.query(CoberturaHistorica).filter_by(
        negocio_id=negocio_id
    ).order_by(
        CoberturaHistorica.fecha_desde, CoberturaHistorica.fecha_hasta,
        CoberturaHistorica.cobertura_id,
    ).all()


@router.post(
    "/{negocio_id}/cobertura-historica",
    response_model=CoberturaHistoricaOut,
    status_code=201,
)
def confirmar_cobertura_historica(
    negocio_id: int,
    datos: CoberturaHistoricaConfirmacion,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    if not db.get(Negocio, negocio_id):
        raise HTTPException(404, "Negocio no encontrado")

    cobertura = CoberturaHistorica(
        negocio_id=negocio_id,
        fecha_desde=datos.fecha_desde,
        fecha_hasta=datos.fecha_hasta,
        estado="confirmada",
        confirmado_por=identidad.usuario.usuario_id,
        confirmado_en=ahora_utc(),
    )
    db.add(cobertura)
    db.flush()
    registrar_evento(
        db,
        usuario_id=identidad.usuario.usuario_id,
        negocio_id=negocio_id,
        accion="confirmar_cobertura_historica",
        recurso="cobertura_historica",
        recurso_id=cobertura.cobertura_id,
        detalle={
            "fecha_desde": datos.fecha_desde.isoformat(),
            "fecha_hasta": datos.fecha_hasta.isoformat(),
            "estado": cobertura.estado,
        },
    )
    db.commit()
    db.refresh(cobertura)
    return cobertura


@router.get("/{negocio_id}/calendario-operativo", response_model=list[CalendarioOperativoOut])
def consultar_calendario_operativo(
    negocio_id: int,
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    if fecha_desde and fecha_hasta and fecha_desde > fecha_hasta:
        raise HTTPException(422, "fecha_desde no puede ser posterior a fecha_hasta")
    consulta = db.query(CalendarioOperativo).filter_by(negocio_id=negocio_id)
    if fecha_desde:
        consulta = consulta.filter(CalendarioOperativo.fecha >= fecha_desde)
    if fecha_hasta:
        consulta = consulta.filter(CalendarioOperativo.fecha <= fecha_hasta)
    return consulta.order_by(CalendarioOperativo.fecha).all()


@router.put(
    "/{negocio_id}/calendario-operativo/{fecha}",
    response_model=CalendarioOperativoOut,
)
def guardar_fecha_operativa(
    negocio_id: int,
    fecha: date,
    datos: CalendarioOperativoUpsert,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    if datos.fecha != fecha:
        raise HTTPException(422, "La fecha de la ruta debe coincidir con la del cuerpo")
    if not db.get(Negocio, negocio_id):
        raise HTTPException(404, "Negocio no encontrado")

    registro = db.query(CalendarioOperativo).filter_by(
        negocio_id=negocio_id, fecha=fecha
    ).first()
    creado = registro is None
    if creado:
        registro = CalendarioOperativo(negocio_id=negocio_id, fecha=fecha)
        db.add(registro)
    registro.estado = datos.estado.value
    registro.minutos_operativos = datos.minutos_operativos
    try:
        db.flush()
    except IntegrityError:
        # Otra transacción insertó la misma fecha tras la consulta inicial.
        db.rollback()
        registro = db.query(CalendarioOperativo).filter_by(
            negocio_id=negocio_id, fecha=fecha
        ).first()
        if registro is None:
            raise HTTPException(409, "No se pudo guardar la fecha operativa")
        creado = False
        registro.estado = datos.estado.value
        registro.minutos_operativos = datos.minutos_operativos
        db.flush()
    registrar_evento(
        db,
        usuario_id=identidad.usuario.usuario_id,
        negocio_id=negocio_id,
        accion="registrar_calendario_operativo" if creado else "actualizar_calendario_operativo",
        recurso="calendario_operativo",
        recurso_id=registro.calendario_operativo_id,
        detalle={"fecha": fecha.isoformat(), "estado": registro.estado},
    )
    db.commit()
    db.refresh(registro)
    return registro


@router.get("/{negocio_id}", response_model=NegocioOut)
def obtener_negocio(
    negocio_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    negocio = db.query(Negocio).filter(Negocio.negocio_id == negocio_id).first()
    if not negocio:
        raise HTTPException(404, "Negocio no encontrado")
    return negocio


@router.get("/{negocio_id}/resumen")
def resumen_negocio(
    negocio_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    """Datos reales para la pantalla 'Mi Negocio' (reemplaza al mock de Empresas)."""
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    negocio = db.query(Negocio).filter(Negocio.negocio_id == negocio_id).first()
    if not negocio:
        raise HTTPException(404, "Negocio no encontrado")

    total_productos = (
        db.query(func.count(Producto.producto_id))
        .filter(Producto.negocio_id == negocio_id, Producto.activo.is_(True))
        .scalar()
    )
    total_categorias = (
        db.query(func.count(func.distinct(Producto.categoria_id)))
        .filter(Producto.negocio_id == negocio_id, Producto.activo.is_(True))
        .scalar()
    )
    total_ventas = (
        db.query(func.count(Venta.venta_id))
        .filter(
            Venta.negocio_id == negocio_id,
            Venta.estado == "vigente",
        )
        .scalar()
    )
    ingresos_totales = (
        db.query(func.coalesce(func.sum(Venta.total), 0))
        .filter(
            Venta.negocio_id == negocio_id,
            Venta.estado == "vigente",
        )
        .scalar()
    )

    return {
        "negocio": {
            "negocio_id": negocio.negocio_id,
            "nombre": negocio.nombre,
            "rfc": negocio.rfc,
            "estado": negocio.estado,
        },
        "total_productos": total_productos or 0,
        "total_categorias": total_categorias or 0,
        "total_ventas": total_ventas or 0,
        "ingresos_totales": float(ingresos_totales or 0),
    }


@router.get("/{negocio_id}/almacenes", response_model=list[AlmacenOut])
def listar_almacenes(
    negocio_id: int,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    return (
        db.query(Almacen)
        .filter(Almacen.negocio_id == negocio_id, Almacen.activo.is_(True))
        .order_by(Almacen.almacen_id)
        .all()
    )


@router.post("/{negocio_id}/almacenes", response_model=AlmacenOut, status_code=201)
def crear_almacen(
    negocio_id: int,
    datos: AlmacenCreate,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    if not db.get(Negocio, negocio_id):
        raise HTTPException(404, "Negocio no encontrado")
    existente = (
        db.query(Almacen.almacen_id)
        .filter(Almacen.negocio_id == negocio_id, Almacen.nombre == datos.nombre)
        .first()
    )
    if existente:
        raise HTTPException(409, "Ya existe un almacén con ese nombre")
    almacen = Almacen(
        negocio_id=negocio_id,
        nombre=datos.nombre,
        activo=True,
        creado_en=ahora_utc(),
    )
    db.add(almacen)
    db.flush()
    registrar_evento(
        db,
        usuario_id=identidad.usuario.usuario_id,
        negocio_id=negocio_id,
        accion="crear_almacen",
        recurso="almacen",
        recurso_id=almacen.almacen_id,
        detalle={"nombre": almacen.nombre},
    )
    db.commit()
    db.refresh(almacen)
    return almacen


@router.get("/{negocio_id}/alertas-stock", response_model=list[AlertaStockOut])
def alertas_stock_bajo(
    negocio_id: int,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    from service.pipeline_service import predecir_producto

    productos = (
        db.query(Producto)
        .filter(
            Producto.negocio_id == negocio_id,
            Producto.activo.is_(True),
        )
        .order_by(Producto.stock_actual.asc(), Producto.nombre.asc())
        .all()
    )
    alertas: list[AlertaStockOut] = []
    for prod in productos:
        demanda_15d: float | None = None
        try:
            pred = predecir_producto(
                negocio_id, prod.producto_id, "15", "calendario", db
            )
            if pred.confianza != "sin_datos":
                demanda_15d = float(pred.cantidad_estimada)
        except Exception:
            demanda_15d = None

        objetivo = max(
            int(prod.stock_minimo or 0),
            int(round(demanda_15d)) if demanda_15d is not None else 0,
        )
        en_alerta = (
            prod.stock_actual <= prod.stock_minimo
            if prod.stock_minimo > 0
            else (demanda_15d is not None and prod.stock_actual < demanda_15d)
        )
        if not en_alerta:
            continue
        sugerencia = max(0, objetivo - prod.stock_actual)
        nivel = "critico" if prod.stock_actual == 0 else "bajo"
        alertas.append(
            AlertaStockOut(
                producto_id=prod.producto_id,
                nombre=prod.nombre,
                stock_actual=prod.stock_actual,
                stock_minimo=prod.stock_minimo,
                demanda_estimada_15d=demanda_15d,
                sugerencia_reorden=sugerencia,
                nivel=nivel,
            )
        )
    return alertas
