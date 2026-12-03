from datetime import datetime

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from models.db_models import (
    Base,
    InventarioMovimiento,
    Negocio,
    Producto,
    Venta,
    VentaDetalle,
)
from service.ventas_service import VentaConMovimientosError, eliminar_venta


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        session.add(Negocio(negocio_id=1, nombre="Demo", estado="activo"))
        session.add(Producto(producto_id=1, negocio_id=1, nombre="Café",
                             precio_unitario=10, stock_actual=20))
        session.add(Venta(venta_id=1, negocio_id=1, fecha_hora=datetime(2026, 9, 1), total=10))
        session.add(VentaDetalle(venta_id=1, producto_id=1, cantidad=1,
                                precio_unitario_venta=10))
        session.commit()
        yield session
    engine.dispose()


def test_delete_sale_removes_its_details(db):
    assert eliminar_venta(1, db)
    assert db.get(Venta, 1) is None
    assert db.query(VentaDetalle).count() == 0
    assert not eliminar_venta(1, db)


def test_delete_sale_with_inventory_movement_is_rejected(db):
    db.add(InventarioMovimiento(
        producto_id=1, tipo_movimiento="salida", cantidad=1,
        referencia_venta_id=1, fecha_hora=datetime(2026, 9, 1),
    ))
    db.commit()
    with pytest.raises(VentaConMovimientosError):
        eliminar_venta(1, db)
    assert db.get(Venta, 1) is not None
    assert db.query(VentaDetalle).count() == 1
