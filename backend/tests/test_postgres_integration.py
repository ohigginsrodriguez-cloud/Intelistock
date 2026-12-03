"""Pruebas transaccionales contra PostgreSQL, aisladas en un esquema temporal."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4
import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from database import get_db
from main import app
from models.db_models import (
    Base, InventarioMovimiento, Membresia, Negocio, Producto, Usuario, Venta,
    VentaDetalle,
)
from models.schemas import LineaVentaCreate, VentaCreate
from service.auth_service import hash_password
from service.ventas_service import ProductoNoDisponibleError, registrar_venta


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
                Membresia(usuario_id=1, negocio_id=1, rol="usuario"),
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
                registrar_venta(datos, db)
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
            assert client.get("/productos/?negocio_id=1").status_code == 200
            assert client.get("/productos/?negocio_id=2").status_code == 404
            sale = {"negocio_id": 1, "detalles": [{"producto_id": 1, "cantidad": 1}]}
            assert client.post("/ventas/", json=sale).status_code == 403
            assert client.post("/ventas/", json={
                "negocio_id": 1, "detalles": [{"producto_id": 2, "cantidad": 1}]
            }, headers={"X-CSRF-Token": csrf}).status_code == 409
            assert client.post("/ventas/", json=sale, headers={
                "X-CSRF-Token": csrf
            }).status_code == 201
    finally:
        app.dependency_overrides.clear()
