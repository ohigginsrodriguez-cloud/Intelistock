from hashlib import sha256
import io

from fastapi import APIRouter, UploadFile, File, Depends, HTTPException
import pandas as pd
from sqlalchemy.orm import Session

from database import get_db
from service.etl_service import limpiar_dataframe
from service.importacion_ventas_service import (
    ImportacionDuplicadaError,
    NegocioNoEncontradoError,
    registrar_importacion,
)
from security.dependencies import Identidad, exigir_permiso, identidad_con_csrf
from security.permissions import Permiso

router = APIRouter(prefix="/importacion", tags=["importacion"])


@router.post("/ventas")
async def importar_ventas(
    negocio_id: int, archivo: UploadFile = File(...), db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    if not archivo.filename or not archivo.filename.lower().endswith((".csv", ".xlsx")):
        raise HTTPException(400, "Solo se aceptan archivos .csv o .xlsx")

    # Evita cargar archivos arbitrariamente grandes en la memoria del proceso web.
    contenido = await archivo.read(10 * 1024 * 1024 + 1)
    if len(contenido) > 10 * 1024 * 1024:
        raise HTTPException(413, "El archivo excede el límite de 10 MB")

    try:
        if archivo.filename.lower().endswith(".csv"):
            df = pd.read_csv(io.BytesIO(contenido))
        else:
            df = pd.read_excel(io.BytesIO(contenido))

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
