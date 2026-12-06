"""Caso de uso: registrar un archivo y sus ventas en una única transacción."""

from decimal import Decimal

import pandas as pd
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from models.db_models import ImportacionVentas, Negocio, Producto, Venta, VentaDetalle

TOTAL_MAXIMO = Decimal("9999999999.99")


class NegocioNoEncontradoError(Exception):
    pass


class ImportacionDuplicadaError(Exception):
    pass


def _insertar_ventas(df: pd.DataFrame, negocio_id: int, db: Session) -> dict:
    productos = {
        producto.nombre: producto.producto_id
        for producto in db.query(Producto)
        .filter(Producto.negocio_id == negocio_id)
        .all()
    }
    aceptadas = df[df["producto"].isin(productos)]
    omitidas = len(df) - len(aceptadas)
    if aceptadas.empty:
        raise ValueError("El archivo no contiene productos reconocidos para este negocio")

    ventas_por_fecha = []
    for fecha, grupo in aceptadas.groupby(aceptadas["fecha"].dt.date):
        total = sum(
            (Decimal(int(fila["cantidad"])) * fila["precio_unitario"]
             for _, fila in grupo.iterrows()),
            Decimal(0),
        )
        if total > TOTAL_MAXIMO:
            raise ValueError(
                "El total de una venta histórica excede el máximo permitido"
            )
        ventas_por_fecha.append((fecha, grupo, total))

    for fecha, grupo, total in ventas_por_fecha:
        venta = Venta(
            negocio_id=negocio_id,
            fecha_hora=fecha,
            total=total,
            tipo_venta="historica",
        )
        db.add(venta)
        db.flush()

        for _, fila in grupo.iterrows():
            db.add(VentaDetalle(
                venta_id=venta.venta_id,
                producto_id=productos[fila["producto"]],
                cantidad=int(fila["cantidad"]),
                precio_unitario_venta=fila["precio_unitario"],
            ))

    return {"insertadas": len(aceptadas), "omitidas": omitidas}


def registrar_importacion(
    df: pd.DataFrame, negocio_id: int, archivo_sha256: str, db: Session
) -> dict:
    """Registra archivo y ventas atómicamente, incluso entre solicitudes concurrentes."""
    if db.get(Negocio, negocio_id) is None:
        raise NegocioNoEncontradoError

    registro = ImportacionVentas(
        negocio_id=negocio_id,
        archivo_sha256=archivo_sha256,
        filas_procesadas=len(df),
        filas_insertadas=0,
        filas_omitidas=0,
    )
    try:
        db.add(registro)
        db.flush()
        resultado = _insertar_ventas(df, negocio_id, db)
        registro.filas_insertadas = resultado["insertadas"]
        registro.filas_omitidas = resultado["omitidas"]
        db.commit()
        return resultado
    except IntegrityError as exc:
        db.rollback()
        if db.query(ImportacionVentas).filter_by(
            negocio_id=negocio_id, archivo_sha256=archivo_sha256
        ).first():
            raise ImportacionDuplicadaError from exc
        raise
    except Exception:
        db.rollback()
        raise
