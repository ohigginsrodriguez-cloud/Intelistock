from sqlalchemy.orm import Session

from models.db_models import InventarioMovimiento, Venta, VentaDetalle


class VentaConMovimientosError(Exception):
    """La venta tiene movimientos de inventario cuyo tratamiento no está definido."""


def eliminar_venta(venta_id: int, db: Session) -> bool:
    """Elimina una venta sin dejar detalles huérfanos.

    No revierte existencias: las ventas históricas importadas no modifican stock.
    Si hay movimientos vinculados, se rechaza el borrado hasta definir su
    tratamiento contable.
    """
    venta = db.get(Venta, venta_id)
    if venta is None:
        return False
    if db.query(InventarioMovimiento.movimiento_id).filter(
        InventarioMovimiento.referencia_venta_id == venta_id
    ).first():
        raise VentaConMovimientosError

    try:
        db.query(VentaDetalle).filter(VentaDetalle.venta_id == venta_id).delete(
            synchronize_session=False
        )
        db.delete(venta)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return True
