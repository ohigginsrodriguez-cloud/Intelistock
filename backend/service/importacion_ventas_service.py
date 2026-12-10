"""Importación de ventas históricas: conciliación, validación y registro atómico.

Estrategia documentada en docs/product/BUSINESS_RULES.md:

- **Atomicidad**: un archivo se registra completo en una transacción o no se
  registra. Las filas con producto no reconocido se omiten y se informan antes
  de confirmar.
- **Conciliación**: si la fila trae ``sku`` se usa solo el SKU (no se recurre al
  nombre para no asignar ventas al producto equivocado); sin SKU se usa el
  nombre exacto del catálogo. Nunca se crean ni fusionan productos.
- **Deduplicación**: el mismo archivo (SHA-256) se rechaza. Como el formato no
  trae identificador de ticket, archivos distintos con las mismas ventas no se
  pueden distinguir con certeza; la validación previa avisa de filas cuya fecha
  y producto ya tienen ventas registradas para que la persona decida.
- Las filas de una misma fecha forman **una** venta histórica de origen
  ``importacion``: es un total del día, no un ticket.
"""

import re
from decimal import Decimal

import pandas as pd
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from core.tiempo import fecha_local_de_venta, filtro_fecha_local
from models.db_models import (
    ImportacionVentas,
    Negocio,
    Producto,
    Usuario,
    Venta,
    VentaDetalle,
)
from service.auditoria_service import registrar_evento

TOTAL_MAXIMO = Decimal("9999999999.99")
MAX_EJEMPLOS = 10


class NegocioNoEncontradoError(Exception):
    pass


class ImportacionDuplicadaError(Exception):
    pass


class ImportacionNoEncontradaError(Exception):
    pass


def nombre_archivo_seguro(nombre: str | None) -> str | None:
    if not nombre:
        return None
    base = re.split(r"[\\/]", nombre)[-1]
    base = "".join(caracter for caracter in base if caracter.isprintable()).strip()
    return base[:255] or None


def _texto(valor) -> str:
    if valor is None or (isinstance(valor, float) and pd.isna(valor)):
        return ""
    return str(valor).strip()


def conciliar(df: pd.DataFrame, negocio_id: int, db: Session) -> pd.DataFrame:
    """Agrega ``producto_id`` (o nulo) y ``motivo_no_reconocido`` a cada fila."""
    productos = db.query(Producto.producto_id, Producto.nombre, Producto.sku).filter(
        Producto.negocio_id == negocio_id
    ).all()
    por_nombre = {nombre: producto_id for producto_id, nombre, _ in productos}
    por_sku = {sku: producto_id for producto_id, _, sku in productos if sku}
    tiene_sku = "sku" in df.columns

    ids, motivos = [], []
    for _, fila in df.iterrows():
        sku = _texto(fila["sku"]).upper() if tiene_sku else ""
        if sku:
            producto_id = por_sku.get(sku)
            ids.append(producto_id)
            motivos.append(None if producto_id else "SKU no registrado")
            continue
        producto_id = por_nombre.get(_texto(fila["producto"]))
        ids.append(producto_id)
        motivos.append(None if producto_id else "Nombre no coincide con el catálogo")
    resultado = df.copy()
    resultado["producto_id"] = pd.array(ids, dtype="Int64")
    resultado["motivo_no_reconocido"] = motivos
    return resultado


def _posibles_duplicados(
    df: pd.DataFrame, negocio_id: int, db: Session
) -> tuple[int, list[dict]]:
    reconocidas = df[df["producto_id"].notna()]
    if reconocidas.empty:
        return 0, []
    desde = reconocidas["fecha"].min().date()
    hasta = reconocidas["fecha"].max().date()
    existentes = {
        (producto_id, fecha_local_de_venta(fecha_hora, tipo))
        for producto_id, fecha_hora, tipo in db.query(
            VentaDetalle.producto_id, Venta.fecha_hora, Venta.tipo_venta
        )
        .join(Venta, Venta.venta_id == VentaDetalle.venta_id)
        .filter(
            Venta.negocio_id == negocio_id,
            Venta.estado == "vigente",
            *filtro_fecha_local(Venta.fecha_hora, Venta.tipo_venta, desde, hasta),
        )
    }
    total, ejemplos = 0, []
    for indice, fila in reconocidas.iterrows():
        clave = (int(fila["producto_id"]), fila["fecha"].date())
        if clave in existentes:
            total += 1
            if len(ejemplos) < MAX_EJEMPLOS:
                ejemplos.append({
                    "fila": int(indice) + 2,
                    "fecha": clave[1].isoformat(),
                    "producto": _texto(fila["producto"]),
                })
    return total, ejemplos


def resumen_validacion(df: pd.DataFrame, negocio_id: int, db: Session) -> dict:
    conciliado = conciliar(df, negocio_id, db)
    reconocidas = conciliado["producto_id"].notna()
    no_reconocidos = sorted({
        _texto(fila["sku"]) if "sku" in conciliado.columns and _texto(fila["sku"])
        else _texto(fila["producto"])
        for _, fila in conciliado[~reconocidas].iterrows()
    })
    duplicados, ejemplos_duplicados = _posibles_duplicados(conciliado, negocio_id, db)
    fechas = conciliado["fecha"]
    return {
        "filas_validas": len(conciliado),
        "filas_reconocidas": int(reconocidas.sum()),
        "filas_omitidas": int((~reconocidas).sum()),
        "productos_no_reconocidos": no_reconocidos,
        "fecha_desde": fechas.min().date().isoformat(),
        "fecha_hasta": fechas.max().date().isoformat(),
        "dias": int(fechas.dt.date.nunique()),
        "usa_sku": "sku" in conciliado.columns,
        "filas_posible_duplicado": duplicados,
        "ejemplos_posible_duplicado": ejemplos_duplicados,
        "muestra": [
            {
                "fila": int(indice) + 2,
                "fecha": fila["fecha"].date().isoformat(),
                "producto": _texto(fila["producto"]),
                "sku": _texto(fila["sku"]) if "sku" in conciliado.columns else None,
                "cantidad": int(fila["cantidad"]),
                "precio_unitario": str(fila["precio_unitario"]),
                "producto_reconocido": not pd.isna(fila["producto_id"]),
                "motivo": _texto(fila["motivo_no_reconocido"]) or None,
            }
            for indice, fila in conciliado.head(8).iterrows()
        ],
    }


def _insertar_ventas(
    df: pd.DataFrame, negocio_id: int, db: Session, registro: ImportacionVentas
) -> dict:
    conciliado = conciliar(df, negocio_id, db)
    aceptadas = conciliado[conciliado["producto_id"].notna()]
    omitidas = len(conciliado) - len(aceptadas)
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
            origen="importacion",
            importacion_id=registro.importacion_id,
            registrada_por=registro.importada_por,
        )
        db.add(venta)
        db.flush()

        for _, fila in grupo.iterrows():
            db.add(VentaDetalle(
                venta_id=venta.venta_id,
                producto_id=int(fila["producto_id"]),
                cantidad=int(fila["cantidad"]),
                precio_unitario_venta=fila["precio_unitario"],
            ))

    return {
        "insertadas": len(aceptadas),
        "omitidas": omitidas,
        "ventas_creadas": len(ventas_por_fecha),
    }


def registrar_importacion(
    df: pd.DataFrame,
    negocio_id: int,
    archivo_sha256: str,
    db: Session,
    *,
    usuario_id: int | None = None,
    nombre_archivo: str | None = None,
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
        nombre_archivo=nombre_archivo_seguro(nombre_archivo),
        importada_por=usuario_id,
        importada_en=ahora_utc(),
    )
    try:
        db.add(registro)
        db.flush()
        resultado = _insertar_ventas(df, negocio_id, db, registro)
        registro.filas_insertadas = resultado["insertadas"]
        registro.filas_omitidas = resultado["omitidas"]
        if usuario_id is not None:
            registrar_evento(
                db, usuario_id=usuario_id, negocio_id=negocio_id,
                accion="importar_ventas_historicas", recurso="importacion_ventas",
                recurso_id=registro.importacion_id,
                detalle={
                    "filas_insertadas": resultado["insertadas"],
                    "filas_omitidas": resultado["omitidas"],
                },
            )
        importacion_id = registro.importacion_id
        db.commit()
        return {**resultado, "importacion_id": importacion_id}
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


def _importacion_dict(registro: ImportacionVentas, usuario: str | None, extra: dict) -> dict:
    return {
        "importacion_id": registro.importacion_id,
        "nombre_archivo": registro.nombre_archivo,
        "importada_en": registro.importada_en,
        "importada_por": registro.importada_por,
        "importada_por_nombre": usuario,
        "filas_procesadas": registro.filas_procesadas,
        "filas_insertadas": registro.filas_insertadas,
        "filas_omitidas": registro.filas_omitidas,
        **extra,
    }


def listar_importaciones(
    db: Session, negocio_id: int, limit: int = 50, offset: int = 0
) -> tuple[list[dict], int]:
    consulta = db.query(ImportacionVentas, Usuario.username).outerjoin(
        Usuario, Usuario.usuario_id == ImportacionVentas.importada_por
    ).filter(ImportacionVentas.negocio_id == negocio_id)
    total = consulta.count()
    filas = consulta.order_by(ImportacionVentas.importacion_id.desc()).offset(
        offset
    ).limit(limit).all()
    return [_importacion_dict(registro, usuario, {}) for registro, usuario in filas], total


def detalle_importacion(db: Session, negocio_id: int, importacion_id: int) -> dict:
    fila = db.query(ImportacionVentas, Usuario.username).outerjoin(
        Usuario, Usuario.usuario_id == ImportacionVentas.importada_por
    ).filter(
        ImportacionVentas.negocio_id == negocio_id,
        ImportacionVentas.importacion_id == importacion_id,
    ).one_or_none()
    if fila is None:
        raise ImportacionNoEncontradaError
    registro, usuario = fila
    ventas, desde, hasta, total = db.query(
        func.count(Venta.venta_id), func.min(Venta.fecha_hora),
        func.max(Venta.fecha_hora), func.coalesce(func.sum(Venta.total), 0),
    ).filter(Venta.importacion_id == importacion_id).one()
    return _importacion_dict(registro, usuario, {
        # Importaciones anteriores a 20261209_20 no quedaron vinculadas a sus ventas.
        "ventas_vinculadas": int(ventas or 0),
        "fecha_desde": desde.date() if desde else None,
        "fecha_hasta": hasta.date() if hasta else None,
        "total_importado": str(Decimal(total).quantize(Decimal("0.01"))),
    })
