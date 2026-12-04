import io
from hashlib import sha256

import pandas as pd
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from database import get_db
from models.db_models import Producto
from security.dependencies import Identidad, exigir_permiso, identidad_con_csrf
from security.permissions import Permiso
from service.etl_service import limpiar_dataframe
from service.importacion_ventas_service import (
    ImportacionDuplicadaError,
    NegocioNoEncontradoError,
    registrar_importacion,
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


def _resumen_validacion(df: pd.DataFrame, negocio_id: int, db: Session) -> dict:
    productos = {
        producto.nombre
        for producto in db.query(Producto).filter(Producto.negocio_id == negocio_id).all()
    }
    reconocidas = df["producto"].isin(productos)
    desconocidos = sorted({
        str(nombre) for nombre in df.loc[~reconocidas, "producto"].tolist()
    })
    muestra = [
        {
            "fila": int(indice) + 2,
            "fecha": fila["fecha"].date().isoformat(),
            "producto": str(fila["producto"]),
            "cantidad": int(fila["cantidad"]),
            "precio_unitario": float(fila["precio_unitario"]),
            "producto_reconocido": bool(fila["producto"] in productos),
        }
        for indice, fila in df.head(5).iterrows()
    ]
    return {
        "filas_validas": len(df),
        "filas_reconocidas": int(reconocidas.sum()),
        "filas_omitidas": int((~reconocidas).sum()),
        "productos_no_reconocidos": desconocidos,
        "muestra": muestra,
    }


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
    return _resumen_validacion(df_limpio, negocio_id, db)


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
            df_limpio, negocio_id, sha256(contenido).hexdigest(), db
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
