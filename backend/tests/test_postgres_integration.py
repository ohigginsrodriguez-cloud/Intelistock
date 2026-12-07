"""Pruebas transaccionales contra PostgreSQL, aisladas en un esquema temporal."""

import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError, OperationalError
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
    OperacionAdministrativa,
    Producto,
    Sesion,
    TrabajoEntrenamiento,
    Usuario,
    Venta,
    VentaDetalle,
)
from models.schemas import LineaVentaCreate, VentaCreate
from service import auth_service, provisioning_service
from service.auth_service import (
    AccesoTemporalmenteBloqueado,
    abrir_sesion,
    cambiar_password,
    hash_password,
    iniciar_sesion,
    validar_credenciales,
)
from service.bootstrap_service import (
    BootstrapNoDisponibleError,
    registrar_primera_cuenta,
)
from service.ciclo_vida_service import (
    ProductoYaInactivoError,
    VentaYaAnuladaError,
    anular_venta,
    dar_baja_producto,
)
from service.entrenamiento_service import solicitar_entrenamiento
from service.inventario_service import (
    SolicitudInventarioDistintaError,
    registrar_ajuste,
    registrar_entrada,
)
from service.provisioning_service import (
    UsernameDuplicadoError,
    provisionar_negocio,
)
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
                Negocio(nombre="Propio", estado="activo"),
                Negocio(nombre="Ajeno", estado="activo"),
                Usuario(username="tester",
                        password_hash=hash_password("password-strong-123")),
            ])
            db.flush()
            db.add_all([
                Producto(negocio_id=1, nombre="Único",
                         precio_unitario=10, stock_actual=1),
                Producto(negocio_id=2, nombre="Ajeno",
                         precio_unitario=10, stock_actual=10),
                Producto(negocio_id=1, nombre="Segundo",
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


def test_postgres_concurrent_inventory_entries_do_not_lose_stock(postgres_engine):
    ready = Barrier(2)

    def ingresar():
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            return registrar_entrada(
                db,
                producto_id=1,
                negocio_id=1,
                usuario_id=1,
                clave=str(uuid4()),
                cantidad=2,
                motivo="Recepción concurrente",
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        resultados = list(pool.map(lambda _: ingresar(), range(2)))
    assert sorted(r.contenido["saldo_resultante"] for r in resultados) == [3, 5]
    with Session(postgres_engine) as db:
        assert db.get(Producto, 1).stock_actual == 5
        assert db.query(OperacionAdministrativa).count() == 2
        assert db.query(InventarioMovimiento).count() == 2


def test_postgres_concurrent_inventory_retry_applies_once_across_products(
    postgres_engine,
):
    ready = Barrier(2)
    clave = str(uuid4())

    def ingresar(producto_id):
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            try:
                resultado = registrar_entrada(
                    db,
                    producto_id=producto_id,
                    negocio_id=1,
                    usuario_id=1,
                    clave=clave,
                    cantidad=2,
                    motivo="Recepción concurrente",
                )
                return resultado.contenido["producto_id"]
            except SolicitudInventarioDistintaError:
                return "clave_usada"

    with ThreadPoolExecutor(max_workers=2) as pool:
        resultados = list(pool.map(ingresar, (1, 3)))
    assert "clave_usada" in resultados
    assert len([resultado for resultado in resultados if resultado != "clave_usada"]) == 1
    with Session(postgres_engine) as db:
        assert db.get(Producto, 1).stock_actual + db.get(Producto, 3).stock_actual == 4
        assert db.query(OperacionAdministrativa).count() == 1
        assert db.query(InventarioMovimiento).count() == 1
        assert db.query(EventoAuditoria).filter_by(
            accion="registrar_entrada_inventario"
        ).count() == 1


def test_postgres_adjustment_serializes_with_sale(postgres_engine):
    ready = Barrier(2)

    def ajustar():
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            registrar_ajuste(
                db,
                producto_id=1,
                negocio_id=1,
                usuario_id=1,
                clave=str(uuid4()),
                saldo_objetivo=5,
                motivo="Conteo concurrente",
            )

    def comprar():
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            registrar_venta(
                VentaCreate(
                    negocio_id=1,
                    detalles=[LineaVentaCreate(producto_id=1, cantidad=1)],
                ),
                db,
                str(uuid4()),
                usuario_id=1,
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(ajustar), pool.submit(comprar)]
        for future in futures:
            future.result(timeout=15)
    with Session(postgres_engine) as db:
        # Ajuste→venta produce 4; venta→ajuste produce 5.
        assert db.get(Producto, 1).stock_actual in (4, 5)
        assert db.query(OperacionAdministrativa).count() == 1
        assert db.query(Venta).count() == 1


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


@pytest.mark.parametrize("misma_clave", [True, False])
def test_postgres_concurrent_sale_cancellations_restore_once(
    postgres_engine, misma_clave,
):
    with Session(postgres_engine) as db:
        venta_id = registrar_venta(
            VentaCreate(
                negocio_id=1,
                detalles=[LineaVentaCreate(producto_id=1, cantidad=1)],
            ),
            db,
            str(uuid4()),
            usuario_id=1,
        )["venta_id"]

    ready = Barrier(2)
    clave = str(uuid4())

    def cancelar(indice):
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            try:
                resultado = anular_venta(
                    db,
                    venta_id=venta_id,
                    negocio_id=1,
                    usuario_id=1,
                    clave=clave if misma_clave else str(uuid4()),
                    motivo="Error de captura",
                )
                return "repetida" if resultado.repetida else "anulada"
            except VentaYaAnuladaError:
                return "conflicto"

    with ThreadPoolExecutor(max_workers=2) as pool:
        resultados = list(pool.map(cancelar, range(2)))
    if misma_clave:
        assert sorted(resultados) == ["anulada", "repetida"]
    else:
        assert sorted(resultados) == ["anulada", "conflicto"]

    with Session(postgres_engine) as db:
        assert db.get(Producto, 1).stock_actual == 1
        assert db.get(Venta, venta_id).estado == "anulada"
        assert db.query(InventarioMovimiento).filter_by(
            referencia_venta_id=venta_id, tipo_movimiento="reversion_venta"
        ).count() == 1
        assert db.query(OperacionAdministrativa).filter_by(
            tipo="anulacion_venta", venta_id=venta_id
        ).count() == 1


def test_postgres_product_deactivation_serializes_with_sale(postgres_engine):
    ready = Barrier(2)

    def vender():
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            try:
                registrar_venta(
                    VentaCreate(
                        negocio_id=1,
                        detalles=[LineaVentaCreate(producto_id=1, cantidad=1)],
                    ),
                    db,
                    str(uuid4()),
                    usuario_id=1,
                )
                return "vendida"
            except ProductoNoDisponibleError:
                return "inactiva"

    def dar_baja():
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            try:
                dar_baja_producto(
                    db,
                    producto_id=1,
                    negocio_id=1,
                    usuario_id=1,
                    clave=str(uuid4()),
                    motivo="Descontinuado",
                )
                return "baja"
            except ProductoYaInactivoError:
                return "ya_inactiva"

    with ThreadPoolExecutor(max_workers=2) as pool:
        venta_futura = pool.submit(vender)
        baja_futura = pool.submit(dar_baja)
        resultados = [venta_futura.result(timeout=15), baja_futura.result(timeout=15)]
    assert resultados[1] == "baja"
    assert resultados[0] in ("vendida", "inactiva")

    with Session(postgres_engine) as db:
        producto = db.get(Producto, 1)
        assert producto.activo is False
        ventas = db.query(Venta).filter_by(tipo_venta="actual").count()
        assert ventas in (0, 1)
        assert producto.stock_actual == (0 if ventas else 1)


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


def test_postgres_password_change_serializes_with_login(
    postgres_engine, monkeypatch,
):
    with Session(postgres_engine) as db:
        _, sesion_actual = abrir_sesion(db, db.get(Usuario, 1))
        token_hash_actual = sesion_actual.token_hash

    password_verificado = Event()
    continuar_login = Event()
    original_verificar = auth_service.verificar_password

    def verificar_y_pausar(usuario, password):
        resultado = original_verificar(usuario, password)
        if resultado and not password_verificado.is_set():
            password_verificado.set()
            assert continuar_login.wait(timeout=10)
        return resultado

    monkeypatch.setattr(auth_service, "verificar_password", verificar_y_pausar)

    def login_con_password_anterior():
        with Session(postgres_engine) as db:
            return iniciar_sesion(db, "tester", "password-strong-123")

    def intentar_cambiar():
        with Session(postgres_engine) as db:
            db.execute(text("SET LOCAL lock_timeout = '1s'"))
            try:
                cambiar_password(
                    db,
                    1,
                    db.get(Sesion, token_hash_actual),
                    "password-strong-123",
                    "new-password-strong-456",
                )
            except OperationalError as exc:
                db.rollback()
                assert getattr(exc.orig, "sqlstate", None) == "55P03"
                return "bloqueado"
            return "cambiado"

    with ThreadPoolExecutor(max_workers=2) as pool:
        login_future = pool.submit(login_con_password_anterior)
        assert password_verificado.wait(timeout=10)
        resultado_cambio = pool.submit(intentar_cambiar).result(timeout=10)
        continuar_login.set()
        assert login_future.result(timeout=10) is not None

    assert resultado_cambio == "bloqueado"
    with Session(postgres_engine) as db:
        cambiar_password(
            db,
            1,
            db.get(Sesion, token_hash_actual),
            "password-strong-123",
            "new-password-strong-456",
        )

    with Session(postgres_engine) as db:
        sesiones = db.query(Sesion).filter_by(usuario_id=1).all()
        assert [sesion.token_hash for sesion in sesiones] == [token_hash_actual]
        assert validar_credenciales(
            db, "tester", "password-strong-123"
        ) is None
        assert validar_credenciales(
            db, "tester", "new-password-strong-456"
        ) is not None
        assert db.query(EventoAuditoria).filter_by(
            accion="inicio_sesion", usuario_id=1
        ).count() == 1
        assert db.query(EventoAuditoria).filter_by(
            accion="cambiar_password", usuario_id=1
        ).count() == 1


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


def test_postgres_concurrent_business_provisioning_has_no_orphans(
    postgres_engine, monkeypatch
):
    ready = Barrier(2)
    hashes_calculados = Barrier(2)
    hash_password_real = provisioning_service.hash_password

    def hash_sincronizado(password):
        password_hash = hash_password_real(password)
        hashes_calculados.wait(timeout=10)
        return password_hash

    monkeypatch.setattr(
        provisioning_service,
        "hash_password",
        hash_sincronizado,
    )

    def provisionar(number):
        with Session(postgres_engine) as db:
            ready.wait(timeout=10)
            try:
                negocio_id = provisionar_negocio(
                    db,
                    f"Piloto concurrente {number}",
                    "concurrent_owner",
                    "password-strong-123",
                )
                return ("creado", negocio_id)
            except UsernameDuplicadoError:
                return ("duplicado", None)

    with ThreadPoolExecutor(max_workers=2) as pool:
        resultados = list(pool.map(provisionar, range(2)))

    assert sorted(resultado[0] for resultado in resultados) == [
        "creado",
        "duplicado",
    ]
    negocio_id = next(
        resultado[1] for resultado in resultados if resultado[0] == "creado"
    )
    with Session(postgres_engine) as db:
        usuario = db.query(Usuario).filter_by(username="concurrent_owner").one()
        membresia = db.query(Membresia).filter_by(
            usuario_id=usuario.usuario_id
        ).one()
        evento = db.query(EventoAuditoria).filter_by(
            accion="provisionar_negocio",
            negocio_id=negocio_id,
        ).one()
        assert db.query(Negocio).filter(
            Negocio.nombre.like("Piloto concurrente %")
        ).count() == 1
        assert membresia.negocio_id == negocio_id
        assert membresia.rol == "superadministrador"
        assert evento.usuario_id is None
        assert evento.recurso_id == negocio_id
