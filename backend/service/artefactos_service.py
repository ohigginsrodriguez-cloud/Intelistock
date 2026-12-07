from pathlib import Path

from sqlalchemy.orm import Session

from core.clock import ahora_utc
from ml.src.contract import ARTIFACT_CONTRACT_VERSION, MODELS_DIR
from models.db_models import ModeloArtefacto, TrabajoEntrenamiento


def _ruta_relativa_segura(path: str | Path) -> str:
    raiz = MODELS_DIR.resolve()
    artefacto = Path(path).resolve()
    if not artefacto.is_file() or not artefacto.is_relative_to(raiz):
        raise ValueError("El artefacto entrenado no está en el directorio permitido")
    return artefacto.relative_to(raiz).as_posix()


def publicar_lote(
    db: Session,
    trabajo: TrabajoEntrenamiento,
    resumen: dict,
) -> None:
    """Activa un lote completo dentro de la transacción del trabajo."""
    if not resumen:
        raise ValueError("El entrenamiento no produjo artefactos")

    preparados = [
        (
            int(producto_id),
            _ruta_relativa_segura(detalle["path"]),
        )
        for producto_id, detalle in resumen.items()
    ]

    db.query(ModeloArtefacto).filter(
        ModeloArtefacto.negocio_id == trabajo.negocio_id,
        ModeloArtefacto.activo.is_(True),
    ).update({ModeloArtefacto.activo: False}, synchronize_session=False)

    for producto_id, ruta_relativa in preparados:
        db.add(
            ModeloArtefacto(
                negocio_id=trabajo.negocio_id,
                producto_id=producto_id,
                trabajo_id=trabajo.trabajo_id,
                ruta_relativa=ruta_relativa,
                contrato_version=ARTIFACT_CONTRACT_VERSION,
                creado_en=ahora_utc(),
                activo=True,
            )
        )
    db.flush()


def _ruta_de_registro(registro: ModeloArtefacto | None) -> Path | None:
    if registro is None or registro.contrato_version != ARTIFACT_CONTRACT_VERSION:
        return None

    raiz = MODELS_DIR.resolve()
    ruta = (raiz / registro.ruta_relativa).resolve()
    if not ruta.is_relative_to(raiz) or not ruta.is_file():
        return None
    return ruta


def obtener_ruta_activa(
    db: Session, negocio_id: int, producto_id: int
) -> Path | None:
    registro = db.query(ModeloArtefacto).filter_by(
        negocio_id=negocio_id,
        producto_id=producto_id,
        activo=True,
    ).first()
    return _ruta_de_registro(registro)


def obtener_rutas_activas(
    db: Session, negocio_id: int
) -> dict[int, Path | None]:
    """Carga en una consulta los artefactos activos de todo el negocio."""
    registros = db.query(ModeloArtefacto).filter_by(
        negocio_id=negocio_id,
        activo=True,
    ).all()
    return {
        registro.producto_id: _ruta_de_registro(registro)
        for registro in registros
    }
