from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy.exc import OperationalError
from database import get_db
from models.db_models import Venta
from service.ventas_service import VentaConMovimientosError
from service.ventas_service import eliminar_venta as eliminar_venta_con_detalles

router = APIRouter(prefix="/ventas", tags=["ventas"])


@router.get("/")
def listar_ventas(negocio_id: int, db: Session = Depends(get_db)):
    try:
        return db.query(Venta).filter(Venta.negocio_id == negocio_id).all()
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")


@router.get("/{venta_id}")
def obtener_venta(venta_id: int, db: Session = Depends(get_db)):
    try:
        venta = db.query(Venta).filter(Venta.venta_id == venta_id).first()
        if not venta:
            raise HTTPException(status_code=404, detail="Venta no encontrada")
        return venta
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")


@router.delete("/{venta_id}")
def eliminar_venta(venta_id: int, db: Session = Depends(get_db)):
    try:
        if not eliminar_venta_con_detalles(venta_id, db):
            raise HTTPException(status_code=404, detail="Venta no encontrada")
        return {"mensaje": "Venta eliminada"}
    except VentaConMovimientosError:
        raise HTTPException(409, "La venta tiene movimientos de inventario asociados")
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")
