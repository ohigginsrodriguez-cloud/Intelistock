from datetime import datetime

import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from models.db_models import (
    Base,
    Negocio,
    OperacionAdministrativa,
    Producto,
    Usuario,
    Venta,
)
from models.schemas import (
    OperacionAdministrativaOut,
    ProductoCreate,
    ProductoOut,
    ProductoUpdate,
    VentaResumenOut,
)


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        session.add(Negocio(negocio_id=1, nombre="Demo", estado="activo"))
        session.add(
            Usuario(
                usuario_id=1,
                username="admin",
                password_hash="hash-de-prueba",
            )
        )
        session.add(
            Producto(
                producto_id=1,
                negocio_id=1,
                nombre="Café",
                precio_unitario=10,
                stock_actual=5,
            )
        )
        session.add(
            Venta(
                venta_id=1,
                negocio_id=1,
                fecha_hora=datetime(2026, 12, 1),
                total=10,
            )
        )
        session.commit()
        yield session
    engine.dispose()


def test_producto_create_admite_stock_inicial_no_negativo_y_output_conserva_stock():
    assert ProductoCreate(
        negocio_id=1,
        nombre="Nuevo",
        precio_unitario=10,
    ).stock_actual == 0
    assert ProductoCreate(
        negocio_id=1,
        nombre="Con saldo",
        precio_unitario=10,
        stock_actual=7,
    ).stock_actual == 7
    with pytest.raises(ValidationError):
        ProductoCreate(
            negocio_id=1,
            nombre="Saldo inválido",
            precio_unitario=10,
            stock_actual=-1,
        )

    salida = ProductoOut.model_validate(
        {
            "producto_id": 1,
            "negocio_id": 1,
            "categoria_id": None,
            "nombre": "Existente",
            "precio_unitario": 10,
            "stock_actual": 8,
            "activo": True,
        }
    )
    assert salida.stock_actual == 8


@pytest.mark.parametrize("schema", [ProductoCreate, ProductoUpdate, ProductoOut])
def test_contratos_producto_rechazan_stock_minimo(schema):
    datos = {"stock_minimo": 2}
    if schema is ProductoCreate:
        datos.update(negocio_id=1, nombre="Nuevo", precio_unitario=10)
    elif schema is ProductoOut:
        datos.update(
            producto_id=1,
            negocio_id=1,
            categoria_id=None,
            nombre="Existente",
            precio_unitario=10,
            stock_actual=8,
            activo=True,
        )
    with pytest.raises(ValidationError):
        schema.model_validate(datos)


def test_contratos_de_lectura_exponen_estado_de_venta():
    salida = VentaResumenOut.model_validate(
        {
            "venta_id": 1,
            "negocio_id": 1,
            "fecha_hora": datetime(2026, 12, 1),
            "total": 10,
            "tipo_venta": "historica",
            "estado": "vigente",
        }
    )
    assert salida.tipo_venta.value == "historica"
    assert salida.estado.value == "vigente"
    assert salida.anulada_en is None


def test_contrato_operacion_no_expone_huella_interna():
    assert "solicitud_sha256" not in OperacionAdministrativaOut.model_fields


def test_restricciones_de_baja_y_operacion_administrativa(db):
    producto = db.get(Producto, 1)
    producto.activo = False
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()

    producto = db.get(Producto, 1)
    producto.activo = False
    producto.dado_baja_en = datetime(2026, 12, 1)
    producto.dado_baja_por = 1
    producto.motivo_baja = "Fuera de catálogo"
    db.commit()
    assert producto.stock_actual == 5

    operacion_valida = OperacionAdministrativa(
        negocio_id=1,
        tipo="entrada",
        idempotency_key="00000000-0000-0000-0000-000000000001",
        solicitud_sha256="a" * 64,
        motivo="Recepción de mercancía",
        usuario_id=1,
        fecha_hora=datetime(2026, 12, 1),
        producto_id=1,
    )
    db.add(operacion_valida)
    db.commit()

    db.add(
        OperacionAdministrativa(
            negocio_id=1,
            tipo="ajuste",
            idempotency_key=operacion_valida.idempotency_key,
            solicitud_sha256="b" * 64,
            motivo="Corrección de conteo",
            usuario_id=1,
            fecha_hora=datetime(2026, 12, 2),
            producto_id=1,
        )
    )
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()

    operacion_invalida = OperacionAdministrativa(
        negocio_id=1,
        tipo="entrada",
        idempotency_key="00000000-0000-0000-0000-000000000002",
        solicitud_sha256="a" * 64,
        motivo="Referencia inválida",
        usuario_id=1,
        fecha_hora=datetime(2026, 12, 1),
        venta_id=1,
    )
    db.add(operacion_invalida)
    with pytest.raises(IntegrityError):
        db.commit()


def test_venta_anulada_requiere_metadatos_coherentes(db):
    venta = db.get(Venta, 1)
    venta.estado = "anulada"
    with pytest.raises(IntegrityError):
        db.commit()


def test_venta_historica_no_puede_anularse(db):
    venta = db.get(Venta, 1)
    venta.tipo_venta = "historica"
    venta.estado = "anulada"
    venta.anulada_en = datetime(2026, 12, 2)
    venta.anulada_por = 1
    venta.motivo_anulacion = "Error de captura"
    with pytest.raises(IntegrityError):
        db.commit()


@pytest.mark.parametrize("motivo", [None, "   "])
def test_operacion_administrativa_rechaza_motivo_nulo_o_vacio(db, motivo):
    db.add(
        OperacionAdministrativa(
            negocio_id=1,
            tipo="entrada",
            idempotency_key="00000000-0000-0000-0000-000000000003",
            solicitud_sha256="a" * 64,
            motivo=motivo,
            usuario_id=1,
            fecha_hora=datetime(2026, 12, 1),
            producto_id=1,
        )
    )
    with pytest.raises(IntegrityError):
        db.commit()
