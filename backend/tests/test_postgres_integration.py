"""Pruebas transaccionales contra PostgreSQL, aisladas en un esquema temporal."""

import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import worker
from core.clock import ahora_utc
from database import get_db
from main import app
from models.db_models import (
    Base,
    EventoAuditoria,
    IntentosLogin,
    InventarioMovimiento,
    Membresia,
    Negocio,
    Producto,
    TrabajoEntrenamiento,
    Usuario,
    Venta,
    VentaDetalle,
)
from models.schemas import LineaVentaCreate, VentaCreate
from service.auth_service import (
    AccesoTemporalmenteBloqueado,
    hash_password,
    validar_credenciales,
)
from service.bootstrap_service import (
    BootstrapNoDisponibleError,
    registrar_primera_cuenta,
)
from service.entrenamiento_service import solicitar_entrenamiento
from service.ventas_service import (
    ProductoNoDisponibleError,
    SolicitudIdempotenteDistintaError,
    registrar_venta,
)


@pytest.fixture
def postgres_engine():
    url = os.getenv("DATABASE_URL")
    if not url or not url.startswith("postgresql+"):
        pytest.skip("Requiere DATABASE_URL con PostgreSQL")

    # Nunca crear ni borrar tablas del esquema público ni datos preexistentes.
    schema = f"test_intelistock_{uuid4().hex}"
    admin_engine = create_engine(url)
    with admin_engine.begin() as connection:
        connection.execute(text(f"CREATE SCHEMA {schema}"))
    engine = create_engine(
        url, connect_args={"options": f"-csearch_path={schema}"}
    )
    try:
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            db.add_all([
                Negocio(negocio_id=1, nombre="Propio", estado="activo"),
                Negocio(negocio_id=2, nombre="Ajeno", estado="activo"),
                Usuario(usuario_id=1, username="tester",
                        password_hash=hash_password("password-strong-123")),
            ])
            db.flush()
            db.add_all([
                Producto(producto_id=1, negocio_id=1, nombre="Único",
                         precio_unitario=10, stock_actual=1),
                Producto(producto_id=2, negocio_id=2, nombre="Ajeno",
                         precio_unitario=10, stock_actual=10),
                Producto(producto_id=3, negocio_id=1, nombre="Segundo",
                         precio_unitario=10, stock_actual=1),
                Membresia(usuario_id=1, negocio_id=1, rol="administrador"),
            ])
            db.commit()
        yield engine
    finally:
        engine.dispose()
        with admin_engine.begin() as connection:
            connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin_engine.dispose()


def test_postgres_concurrent_sales_cannot_oversell(postgres_engine):
    ready = Barrier(2)
    datos = VentaCreate(
        negocio_id=1, detalles=[LineaVentaCreate(producto_id=1, cantidad=1)]
    )

    def comprar():
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            try:
                registrar_venta(datos, db, str(uuid4()), usuario_id=1)
                return "vendida"
            except ProductoNoDisponibleError:
                return "sin_stock"

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: comprar(), range(2)))

    assert sorted(results) == ["sin_stock", "vendida"]
    with Session(postgres_engine) as db:
        assert db.get(Producto, 1).stock_actual == 0
        assert db.query(Venta).count() == 1
        assert db.query(VentaDetalle).count() == 1
        assert db.query(InventarioMovimiento).count() == 1


def test_postgres_concurrent_product_names_are_unique_per_business(postgres_engine):
    ready = Barrier(2)

    def crear_producto():
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            try:
                db.add(Producto(
                    negocio_id=1, nombre="Concurrente",
                    precio_unitario=10, stock_actual=0,
                ))
                db.commit()
                return "creado"
            except IntegrityError:
                db.rollback()
                return "duplicado"

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(lambda _: crear_producto(), range(2))) == [
            "creado", "duplicado",
        ]
    with Session(postgres_engine) as db:
        assert db.query(Producto).filter_by(
            negocio_id=1, nombre="Concurrente"
        ).count() == 1


def test_postgres_cookie_csrf_and_membership(postgres_engine):
    def scoped_db():
        with Session(postgres_engine) as db:
            yield db

    app.dependency_overrides[get_db] = scoped_db
    try:
        with TestClient(app) as client:
            assert client.get("/productos/?negocio_id=1").status_code == 401
            response = client.post("/auth/login", json={
                "username": "tester", "password": "password-strong-123"
            })
            assert response.status_code == 200
            csrf = response.json()["csrf_token"]
            sale_key = str(uuid4())
            assert client.get("/productos/?negocio_id=1").status_code == 200
            assert client.get("/productos/?negocio_id=2").status_code == 404
            sale = {"negocio_id": 1, "detalles": [{"producto_id": 1, "cantidad": 1}]}
            assert client.post("/ventas/", json=sale).status_code == 403
            assert client.post("/ventas/", json={
                "negocio_id": 1, "detalles": [{"producto_id": 2, "cantidad": 1}]
            }, headers={"X-CSRF-Token": csrf, "Idempotency-Key": sale_key}).status_code == 409
            sale_response = client.post("/ventas/", json=sale, headers={
                "X-CSRF-Token": csrf, "Idempotency-Key": sale_key
            })
            assert sale_response.status_code == 201
            assert client.post("/ventas/", json=sale, headers={
                "X-CSRF-Token": csrf, "Idempotency-Key": sale_key
            }).json() == sale_response.json()
            queued = client.post("/ml/entrenar?negocio_id=1", headers={
                "X-CSRF-Token": csrf
            })
            assert queued.status_code == 202
            assert client.get(f"/ml/trabajos/{queued.json()['trabajo_id']}").status_code == 200
    finally:
        app.dependency_overrides.clear()


def test_postgres_parallel_enqueue_is_idempotent(postgres_engine):
    ready = Barrier(2)

    def encolar():
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            return solicitar_entrenamiento(db, 1, 1).trabajo_id

    with ThreadPoolExecutor(max_workers=2) as pool:
        ids = list(pool.map(lambda _: encolar(), range(2)))
    assert ids[0] == ids[1]
    with Session(postgres_engine) as db:
        assert db.query(TrabajoEntrenamiento).count() == 1


def test_postgres_parallel_workers_take_different_jobs(postgres_engine):
    with Session(postgres_engine) as db:
        db.add_all([
            TrabajoEntrenamiento(
                negocio_id=1, solicitado_por=1, estado="pendiente",
                solicitado_en=ahora_utc(),
            ),
            TrabajoEntrenamiento(
                negocio_id=2, solicitado_por=1, estado="pendiente",
                solicitado_en=ahora_utc(),
            ),
        ])
        db.commit()

    ready = Barrier(2)

    def tomar():
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            return worker.tomar_siguiente(db)

    with ThreadPoolExecutor(max_workers=2) as pool:
        ids = list(pool.map(lambda _: tomar(), range(2)))
    assert sorted(ids) == [1, 2]


def test_postgres_parallel_retries_return_same_sale(postgres_engine):
    ready = Barrier(2)
    datos = VentaCreate(
        negocio_id=1, detalles=[LineaVentaCreate(producto_id=1, cantidad=1)]
    )
    clave = str(uuid4())

    def comprar():
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            return registrar_venta(datos, db, clave, usuario_id=1)

    with ThreadPoolExecutor(max_workers=2) as pool:
        receipts = list(pool.map(lambda _: comprar(), range(2)))
    assert receipts[0] == receipts[1]
    with Session(postgres_engine) as db:
        assert db.get(Producto, 1).stock_actual == 0
        assert db.query(Venta).count() == 1
        assert db.query(InventarioMovimiento).count() == 1
        assert db.query(EventoAuditoria).filter_by(accion="registrar_venta").count() == 1
        with pytest.raises(SolicitudIdempotenteDistintaError):
            registrar_venta(
                VentaCreate(negocio_id=1, detalles=[
                    LineaVentaCreate(producto_id=1, cantidad=2)
                ]), db, clave, usuario_id=1
            )


def test_postgres_same_key_cannot_sell_different_products(postgres_engine):
    ready = Barrier(2)
    clave = str(uuid4())

    def comprar(producto_id):
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            try:
                registrar_venta(
                    VentaCreate(negocio_id=1, detalles=[
                        LineaVentaCreate(producto_id=producto_id, cantidad=1)
                    ]), db, clave, usuario_id=1
                )
                return "vendida"
            except SolicitudIdempotenteDistintaError:
                return "clave_usada"

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(comprar, (1, 3))) == ["clave_usada", "vendida"]
    with Session(postgres_engine) as db:
        assert db.get(Producto, 1).stock_actual + db.get(Producto, 3).stock_actual == 1
        assert db.query(Venta).count() == 1
        assert db.query(InventarioMovimiento).count() == 1


def test_postgres_parallel_login_attempts_share_one_limit(postgres_engine):
    ready = Barrier(2)

    def try_login():
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            return validar_credenciales(db, "tester", "incorrecta")

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert list(pool.map(lambda _: try_login(), range(2))) == [None, None]

    with Session(postgres_engine) as db:
        assert db.query(IntentosLogin).one().fallos == 2
        for _ in range(3):
            assert validar_credenciales(db, "tester", "incorrecta") is None
        with pytest.raises(AccesoTemporalmenteBloqueado):
            validar_credenciales(db, "tester", "password-strong-123")


def test_postgres_only_one_first_account_under_concurrency(postgres_engine):
    with Session(postgres_engine) as db:
        db.query(Membresia).delete()
        db.query(Usuario).delete()
        db.commit()

    ready = Barrier(2)
    password_hash = hash_password("password-strong-123")

    def bootstrap(number):
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            try:
                registrar_primera_cuenta(
                    db, f"first_{number}", password_hash, negocio_id=1
                )
                return "creada"
            except BootstrapNoDisponibleError:
                return "rechazada"

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(bootstrap, range(2))) == ["creada", "rechazada"]
    with Session(postgres_engine) as db:
        assert db.query(Usuario).count() == 1
        assert db.query(Membresia).count() == 1
