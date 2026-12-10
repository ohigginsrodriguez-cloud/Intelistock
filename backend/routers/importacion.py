import io
from hashlib import sha256

import pandas as pd
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from sqlalchemy.orm import Session

from database import get_db
from security.dependencies import (
    Identidad,
    exigir_permiso,
    identidad_actual,
    identidad_con_csrf,
)
from security.permissions import Permiso
from service.etl_service import limpiar_dataframe
from service.importacion_ventas_service import (
    ImportacionDuplicadaError,
    ImportacionNoEncontradaError,
    NegocioNoEncontradoError,
    detalle_importacion,
    listar_importaciones,
    registrar_importacion,
    resumen_validacion,
)

router = APIRouter(prefix="/importacion", tags=["importacion"])


async def _leer_archivo(archivo: UploadFile) -> tuple[bytes, pd.DataFrame]:
    if not archivo.filename or not archivo.filename.lower().endswith((".csv", ".xlsx")):
        raise HTTPException(400, "Solo se aceptan archivos .csv o .xlsx")

    contenido = await archivo.read(10 * 1024 * 1024 + 1)
    if len(contenido) > 10 * 1024 * 1024:
        raise HTTPException(413, "El archivo excede el límite de 10 MB")

    try:
        if archivo.filename.lower().endswith(".csv"):
            return contenido, pd.read_csv(io.BytesIO(contenido))
        return contenido, pd.read_excel(io.BytesIO(contenido))
    except Exception as exc:
        raise HTTPException(400, "No se pudo leer el archivo. Verifica que sea un CSV o XLSX válido") from exc


@router.post("/ventas/validar")
async def validar_importacion_ventas(
    negocio_id: int, archivo: UploadFile = File(...), db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    _, df = await _leer_archivo(archivo)
    try:
        df_limpio = limpiar_dataframe(df)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return resumen_validacion(df_limpio, negocio_id, db)


@router.post("/ventas")
async def importar_ventas(
    negocio_id: int, archivo: UploadFile = File(...), db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    contenido, df = await _leer_archivo(archivo)
    try:
        df_limpio = limpiar_dataframe(df)
        resultado = registrar_importacion(
            df_limpio, negocio_id, sha256(contenido).hexdigest(), db,
            usuario_id=identidad.usuario.usuario_id,
            nombre_archivo=archivo.filename,
        )

    except ImportacionDuplicadaError:
        raise HTTPException(409, "Este archivo ya fue importado para el negocio")
    except NegocioNoEncontradoError:
        raise HTTPException(404, "Negocio no encontrado")
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception:
        db.rollback()
        raise

    return {
        "mensaje": "Importación completada",
        "filas_procesadas": len(df_limpio),
        **resultado,
    }


@router.get("/ventas")
def historial_importaciones(
    negocio_id: int,
    response: Response,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    importaciones, total = listar_importaciones(db, negocio_id, limit, offset)
    response.headers["X-Total-Count"] = str(total)
    return importaciones


@router.get("/ventas/{importacion_id}")
def detalle_de_importacion(
    importacion_id: int,
    negocio_id: int,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    try:
        return detalle_importacion(db, negocio_id, importacion_id)
    except ImportacionNoEncontradaError as exc:
        raise HTTPException(404, "Importación no encontrada") from exc
