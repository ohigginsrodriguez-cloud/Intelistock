from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from core.csv_seguro import generar_csv
from core.errores import ErrorDominio
from database import get_db
from models.schemas import (
    AnulacionVentaOut,
    EstadoVenta,
    MotivoAdministrativoCreate,
    TipoVenta,
    VentaCreate,
    VentaHistoricaCreate,
    VentaOut,
    VentaResumenOut,
)
from security.dependencies import (
    Identidad,
    exigir_permiso,
    identidad_actual,
    identidad_con_csrf,
)
from security.permissions import Permiso, hoy_negocio
from service import ventas_service
from service.ciclo_vida_service import (
    RecursoNoEncontradoError,
    SolicitudAdministrativaDistintaError,
    VentaHistoricaNoAnulableError,
    VentaYaAnuladaError,
    anular_venta,
)
from service.ventas_service import (
    ExportacionDemasiadoGrandeError,
    FiltrosVentas,
    PrecioCambiadoError,
    ProductoNoDisponibleError,
    SolicitudIdempotenteDistintaError,
)

router = APIRouter(prefix="/ventas", tags=["ventas"])


def _negocio_visible(db: Session, identidad: Identidad, venta_id: int) -> int:
    negocio_id = ventas_service.negocio_visible_por_venta(
        db, identidad.usuario.usuario_id, venta_id
    )
    if negocio_id is None:
        raise HTTPException(404, "Venta no encontrada")
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    return negocio_id


@router.post("/", status_code=201)
def crear_venta(
    datos: VentaCreate, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
    idempotency_key: UUID | None = Header(None, alias="Idempotency-Key"),
):
    exigir_permiso(db, identidad, datos.negocio_id, Permiso.OPERAR)
    if idempotency_key is None:
        raise HTTPException(428, "Envía una clave Idempotency-Key nueva por venta")
    try:
        return ventas_service.registrar_venta(
            datos, db, str(idempotency_key),
            usuario_id=identidad.usuario.usuario_id,
        )
    except ProductoNoDisponibleError as exc:
        raise ErrorDominio(409, exc.code, str(exc), {"productos": exc.productos}) from exc
    except PrecioCambiadoError as exc:
        raise ErrorDominio(
            409, "precio_cambiado",
            "El precio de uno o más productos cambió. Revisa el total antes de registrar.",
            {"productos": exc.productos},
        ) from exc
    except SolicitudIdempotenteDistintaError:
        raise HTTPException(409, "La clave ya se utilizó para otra venta")


def _filtros(
    desde: date | None = Query(default=None),
    hasta: date | None = Query(default=None),
    tipo_venta: TipoVenta | None = Query(default=None),
    estado: EstadoVenta | None = Query(default=None),
    origen: Literal["caja", "legado", "captura_manual", "importacion"] | None = Query(
        default=None
    ),
    producto_id: int | None = Query(default=None, gt=0),
    venta_id: int | None = Query(default=None, gt=0),
    registrada_por: int | None = Query(default=None, gt=0),
) -> FiltrosVentas:
    if desde and hasta and desde > hasta:
        raise HTTPException(422, "La fecha inicial no puede ser posterior a la final")
    return FiltrosVentas(
        desde=desde, hasta=hasta,
        tipo_venta=tipo_venta.value if tipo_venta else None,
        estado=estado.value if estado else None,
        origen=origen, producto_id=producto_id, venta_id=venta_id,
        registrada_por=registrada_por,
    )


@router.get("/", response_model=list[VentaResumenOut])
def listar_ventas(
    negocio_id: int,
    response: Response,
    limit: int = Query(100, ge=1, le=100),
    offset: int = Query(0, ge=0),
    orden: Literal["recientes", "antiguas", "total_desc"] = "recientes",
    filtros: FiltrosVentas = Depends(_filtros),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    """Lista paginada; el total filtrado va en ``X-Total-Count``."""
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    try:
        ventas, total = ventas_service.listar_ventas(
            db, negocio_id, limit=limit, offset=offset, filtros=filtros, orden=orden,
        )
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")
    response.headers["X-Total-Count"] = str(total)
    return ventas


ETIQUETAS_ORIGEN = {
    "caja": "Ticket de caja",
    "legado": "Registro anterior",
    "captura_manual": "Captura histórica",
    "importacion": "Importación (total del día)",
}


@router.get("/operaciones/{idempotency_key}")
def consultar_operacion_venta(
    idempotency_key: UUID,
    negocio_id: int,
    response: Response,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    """Permite recuperar el resultado de un envío cuya respuesta se perdió.

    No crea ni modifica nada. 404 significa que esa clave no registró una venta
    de esta cuenta en este negocio (todavía); reenviar con la misma clave es
    seguro porque la creación es idempotente.
    """
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    response.headers["Cache-Control"] = "no-store"
    resultado = ventas_service.operacion_de_venta(
        db, negocio_id, identidad.usuario.usuario_id, str(idempotency_key)
    )
    if resultado is None:
        raise ErrorDominio(404, "operacion_no_encontrada", "No hay una venta registrada con esta operación")
    return resultado


@router.get("/exportar")
def exportar_ventas(
    negocio_id: int,
    filtros: FiltrosVentas = Depends(_filtros),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    """CSV con **todas** las ventas que cumplen los filtros, no solo una página."""
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    try:
        ventas = ventas_service.exportar_ventas(db, negocio_id, filtros)
    except ExportacionDemasiadoGrandeError as exc:
        raise HTTPException(
            413,
            f"La exportación supera {ventas_service.MAXIMO_EXPORTACION} ventas. "
            "Acota el rango de fechas.",
        ) from exc
    contenido = generar_csv(
        ["Folio", "Fecha", "Hora", "Origen", "Estado", "Productos", "Unidades",
         "Total (MXN)", "Registró", "Motivo de anulación"],
        (
            [
                venta["venta_id"],
                venta["fecha_local"].isoformat() if venta["fecha_local"] else "",
                (
                    _hora_local(venta["fecha_hora"])
                    if venta["tipo_venta"] == "actual" and venta["fecha_hora"] else ""
                ),
                ETIQUETAS_ORIGEN.get(venta["origen"], venta["origen"]),
                "Anulada" if venta["estado"] == "anulada" else "Vigente",
                venta["lineas"],
                venta["unidades"],
                venta["total"],
                venta["registrada_por_nombre"] or "",
                venta["motivo_anulacion"] or "",
            ]
            for venta in ventas
        ),
    )
    nombre = f"ventas_{hoy_negocio().isoformat()}.csv"
    return Response(
        content=contenido,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{nombre}"',
            "Cache-Control": "no-store",
        },
    )


def _hora_local(instante) -> str:
    from datetime import timezone

    from core.tiempo import ZONA

    return instante.replace(tzinfo=timezone.utc).astimezone(ZONA).strftime("%H:%M")


@router.post("/historicas", status_code=201)
def crear_venta_historica(
    datos: VentaHistoricaCreate, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
    idempotency_key: UUID | None = Header(None, alias="Idempotency-Key"),
):
    exigir_permiso(db, identidad, datos.negocio_id, Permiso.ADMINISTRAR)
    if idempotency_key is None:
        raise HTTPException(428, "Envía una clave Idempotency-Key nueva por ticket")
    try:
        return ventas_service.registrar_venta_historica(
            datos, db, str(idempotency_key),
            usuario_id=identidad.usuario.usuario_id,
        )
    except ProductoNoDisponibleError as exc:
        raise ErrorDominio(409, exc.code, str(exc), {"productos": exc.productos}) from exc
    except SolicitudIdempotenteDistintaError:
        raise HTTPException(409, "La clave ya se utilizó para otro ticket")


@router.get("/{venta_id}", response_model=VentaOut)
def obtener_venta(
    venta_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    try:
        # Misma respuesta si no existe o pertenece a un negocio sin membresía.
        negocio_id = ventas_service.negocio_visible_por_venta(
            db, identidad.usuario.usuario_id, venta_id
        )
        if negocio_id is None:
            raise HTTPException(status_code=404, detail="Venta no encontrada")
        exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
        return ventas_service.detalle_venta(db, ventas_service.obtener_venta(db, venta_id))
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")


@router.post(
    "/{venta_id}/anulacion",
    response_model=AnulacionVentaOut,
    status_code=201,
)
def crear_anulacion_venta(
    venta_id: int,
    datos: MotivoAdministrativoCreate,
    response: Response,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
    idempotency_key: UUID | None = Header(None, alias="Idempotency-Key"),
):
    negocio_id = _negocio_visible(db, identidad, venta_id)
    if idempotency_key is None:
        raise HTTPException(428, "Envía una clave Idempotency-Key")
    try:
        resultado = anular_venta(
            db,
            venta_id=venta_id,
            negocio_id=negocio_id,
            usuario_id=identidad.usuario.usuario_id,
            clave=str(idempotency_key),
            motivo=datos.motivo,
        )
    except RecursoNoEncontradoError:
        raise HTTPException(404, "Venta no encontrada")
    except VentaHistoricaNoAnulableError:
        raise HTTPException(409, "Las ventas históricas no se pueden anular")
    except VentaYaAnuladaError:
        raise HTTPException(409, "La venta ya fue anulada")
    except SolicitudAdministrativaDistintaError:
        raise HTTPException(409, "La clave ya se utilizó para otra operación")
    if resultado.repetida:
        response.status_code = 200
    return resultado.contenido
