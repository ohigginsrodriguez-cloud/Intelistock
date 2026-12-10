from datetime import date, datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from core.clock import ahora_utc
from database import get_db
from main import app
from models.db_models import (
    Base,
    CoberturaHistorica,
    EventoAuditoria,
    IntentosLogin,
    InventarioMovimiento,
    Membresia,
    Negocio,
    OperacionAdministrativa,
    Producto,
    Sesion,
    Usuario,
    Venta,
    VentaDetalle,
)
from models.schemas import ProductoCreate
from routers import productos as productos_router
from security.permissions import hoy_negocio
from service.auth_service import abrir_sesion, hash_password, verificar_password
from service.ciclo_vida_service import anular_venta, dar_baja_producto
from service.inventario_service import (
    ValorInventarioInvalidoError,
    registrar_ajuste,
    registrar_entrada,
)


@pytest.fixture
def auth_db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        db.add_all([
            Negocio(negocio_id=1, nombre="Propio", estado="activo"),
            Negocio(negocio_id=2, nombre="Ajeno", estado="activo"),
        ])
        db.add_all([
            Producto(producto_id=1, negocio_id=1, nombre="Propio",
                     precio_unitario=10, stock_actual=10),
            Producto(producto_id=2, negocio_id=2, nombre="Ajeno",
                     precio_unitario=10, stock_actual=10),
            Producto(producto_id=3, negocio_id=1, nombre="Propio 2",
                     precio_unitario=5, stock_actual=1),
            Venta(venta_id=1, negocio_id=2, fecha_hora=datetime(2026, 1, 1), total=10),
        ])
        db.add_all([
            Usuario(usuario_id=1, username="admin", password_hash=hash_password("password-strong-123")),
            Usuario(usuario_id=2, username="operator", password_hash=hash_password("password-strong-123")),
            Usuario(usuario_id=3, username="super", password_hash=hash_password("password-strong-123"),
                    es_admin_plataforma=True),
            Usuario(usuario_id=4, username="otheradmin", password_hash=hash_password("password-strong-123")),
        ])
        db.add_all([
            Membresia(usuario_id=1, negocio_id=1, rol="administrador"),
            Membresia(usuario_id=2, negocio_id=1, rol="usuario"),
            Membresia(usuario_id=3, negocio_id=1, rol="administrador"),
            Membresia(usuario_id=4, negocio_id=2, rol="administrador"),
        ])
        db.commit()
        yield db
    engine.dispose()


@pytest.fixture
def client(auth_db):
    def override():
        yield auth_db

    app.dependency_overrides[get_db] = override
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()


def login(client, username="admin"):
    response = client.post(
        "/auth/login",
        json={"username": username, "password": "password-strong-123"},
    )
    assert response.status_code == 200, response.text
    assert "httponly" in response.headers["set-cookie"].lower()
    assert "samesite=strict" in response.headers["set-cookie"].lower()
    return response.json()["csrf_token"]


def test_stock_alert_endpoint_is_removed_for_valid_session(client):
    login(client)
    assert client.get("/negocios/1/alertas-stock").status_code == 404


def inventario_headers(csrf, clave="f9901245-1ae0-4436-8a44-1c943839ccef"):
    return {"X-CSRF-Token": csrf, "Idempotency-Key": clave}


def test_inventory_operations_require_session_csrf_admin_and_valid_key(
    client, auth_db,
):
    url = "/productos/1/inventario/entradas"
    payload = {"cantidad": 2, "motivo": "Recepción"}
    assert client.post(url, json=payload).status_code == 401

    csrf = login(client)
    assert client.post(url, json=payload).status_code == 403
    assert client.post(
        url, json=payload, headers={"X-CSRF-Token": csrf}
    ).status_code == 428
    assert client.post(
        url,
        json=payload,
        headers={"X-CSRF-Token": csrf, "Idempotency-Key": "no-es-uuid"},
    ).status_code == 422

    csrf = login(client, "operator")
    assert client.post(
        url, json=payload, headers=inventario_headers(csrf)
    ).status_code == 403
    assert auth_db.get(Producto, 1).stock_actual == 10


def test_inventory_operations_hide_foreign_and_missing_products(client):
    csrf = login(client)
    headers = inventario_headers(csrf)
    payload = {"cantidad": 2, "motivo": "Recepción"}
    assert client.post(
        "/productos/2/inventario/entradas", json=payload, headers=headers
    ).status_code == 404
    assert client.post(
        "/productos/999/inventario/entradas", json=payload, headers=headers
    ).status_code == 404


@pytest.mark.parametrize(
    ("payload", "status"),
    [
        ({"cantidad": 0, "motivo": "Recepción"}, 422),
        ({"cantidad": -1, "motivo": "Recepción"}, 422),
        ({"cantidad": 1, "motivo": "   "}, 422),
        ({"cantidad": 1, "motivo": 123}, 422),
        ({"cantidad": 1, "motivo": "x" * 501}, 422),
        ({"cantidad": 1, "motivo": "Recepción", "extra": True}, 422),
    ],
)
def test_inventory_entry_validates_payload(client, payload, status):
    csrf = login(client)
    assert client.post(
        "/productos/1/inventario/entradas",
        json=payload,
        headers=inventario_headers(csrf),
    ).status_code == status


def test_inventory_entry_is_atomic_audited_and_idempotent(client, auth_db):
    csrf = login(client)
    headers = inventario_headers(csrf)
    payload = {"cantidad": 4, "motivo": "  Recepción semanal  "}
    response = client.post(
        "/productos/1/inventario/entradas", json=payload, headers=headers
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["tipo"] == "entrada"
    assert body["cantidad"] == 4
    assert body["saldo_anterior"] == 10
    assert body["saldo_resultante"] == 14
    assert body["motivo"] == "Recepción semanal"
    assert "solicitud_sha256" not in body

    replay = client.post(
        "/productos/1/inventario/entradas", json=payload, headers=headers
    )
    assert replay.status_code == 200
    assert replay.json() == body
    assert auth_db.get(Producto, 1).stock_actual == 14
    assert auth_db.query(OperacionAdministrativa).count() == 1
    assert auth_db.query(InventarioMovimiento).count() == 1
    evento = auth_db.query(EventoAuditoria).filter_by(
        accion="registrar_entrada_inventario"
    ).one()
    assert evento.detalle["motivo"] == "Recepción semanal"
    assert "solicitud_sha256" not in evento.detalle

    conflict = client.post(
        "/productos/1/inventario/entradas",
        json={"cantidad": 5, "motivo": "Recepción semanal"},
        headers=headers,
    )
    assert conflict.status_code == 409
    assert auth_db.get(Producto, 1).stock_actual == 14


def test_inventory_entry_rejects_inactive_product(client, auth_db):
    producto = auth_db.get(Producto, 1)
    producto.activo = False
    producto.dado_baja_en = ahora_utc()
    producto.dado_baja_por = 1
    producto.motivo_baja = "Fuera de catálogo"
    auth_db.commit()
    csrf = login(client)
    response = client.post(
        "/productos/1/inventario/entradas",
        json={"cantidad": 1, "motivo": "Recepción"},
        headers=inventario_headers(csrf),
    )
    assert response.status_code == 409
    assert auth_db.get(Producto, 1).stock_actual == 10


@pytest.mark.parametrize(
    ("objetivo", "anterior", "cantidad"),
    [(15, 10, 5), (3, 10, 7), (0, 10, 10)],
)
def test_inventory_adjustment_uses_target_balance(
    client, auth_db, objetivo, anterior, cantidad,
):
    csrf = login(client)
    response = client.post(
        "/productos/1/inventario/ajustes",
        json={"saldo_objetivo": objetivo, "motivo": "Conteo físico"},
        headers=inventario_headers(csrf),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["tipo"] == "ajuste"
    assert body["saldo_anterior"] == anterior
    assert body["saldo_resultante"] == objetivo
    assert body["cantidad"] == cantidad
    assert auth_db.get(Producto, 1).stock_actual == objetivo


def test_inventory_adjustment_allows_inactive_and_rejects_same_balance(
    client, auth_db,
):
    producto = auth_db.get(Producto, 1)
    producto.activo = False
    producto.dado_baja_en = ahora_utc()
    producto.dado_baja_por = 1
    producto.motivo_baja = "Fuera de catálogo"
    auth_db.commit()
    csrf = login(client)
    headers = inventario_headers(csrf)
    assert client.post(
        "/productos/1/inventario/ajustes",
        json={"saldo_objetivo": 10, "motivo": "Conteo físico"},
        headers=headers,
    ).status_code == 409
    assert auth_db.query(OperacionAdministrativa).count() == 0
    assert client.post(
        "/productos/1/inventario/ajustes",
        json={"saldo_objetivo": 8, "motivo": "Conteo físico"},
        headers=headers,
    ).status_code == 201
    assert auth_db.get(Producto, 1).stock_actual == 8


def test_inventory_adjustment_validates_and_is_idempotent(client, auth_db):
    csrf = login(client)
    headers = inventario_headers(csrf)
    url = "/productos/1/inventario/ajustes"
    assert client.post(
        url,
        json={"saldo_objetivo": -1, "motivo": "Conteo"},
        headers=headers,
    ).status_code == 422
    assert client.post(
        url,
        json={"saldo_objetivo": 8, "motivo": "   "},
        headers=headers,
    ).status_code == 422

    payload = {"saldo_objetivo": 8, "motivo": "  Conteo  "}
    primera = client.post(url, json=payload, headers=headers)
    assert primera.status_code == 201
    repetida = client.post(url, json=payload, headers=headers)
    assert repetida.status_code == 200
    assert repetida.json() == primera.json()
    assert client.post(
        url,
        json={"saldo_objetivo": 7, "motivo": "Conteo"},
        headers=headers,
    ).status_code == 409
    assert auth_db.get(Producto, 1).stock_actual == 8
    assert auth_db.query(OperacionAdministrativa).count() == 1
    evento = auth_db.query(EventoAuditoria).filter_by(
        accion="registrar_ajuste_inventario"
    ).one()
    assert evento.detalle["motivo"] == "Conteo"
    assert "solicitud_sha256" not in evento.detalle


@pytest.mark.parametrize("cantidad", [0, -1, True, 1.5, "1"])
def test_inventory_service_rejects_invalid_entry_before_db_changes(
    auth_db, cantidad,
):
    estado_antes = (
        auth_db.get(Producto, 1).stock_actual,
        auth_db.query(OperacionAdministrativa).count(),
        auth_db.query(InventarioMovimiento).count(),
        auth_db.query(EventoAuditoria).count(),
    )
    with pytest.raises(ValorInventarioInvalidoError):
        registrar_entrada(
            auth_db,
            producto_id=1,
            negocio_id=1,
            usuario_id=1,
            clave="ef03b2b8-cf88-4777-8fa0-b7fb0dc137d2",
            cantidad=cantidad,
            motivo="Recepción",
        )
    assert (
        auth_db.get(Producto, 1).stock_actual,
        auth_db.query(OperacionAdministrativa).count(),
        auth_db.query(InventarioMovimiento).count(),
        auth_db.query(EventoAuditoria).count(),
    ) == estado_antes


@pytest.mark.parametrize("saldo_objetivo", [-1, True, 1.5, "1"])
def test_inventory_service_rejects_invalid_target_before_db_changes(
    auth_db, saldo_objetivo,
):
    estado_antes = (
        auth_db.get(Producto, 1).stock_actual,
        auth_db.query(OperacionAdministrativa).count(),
        auth_db.query(InventarioMovimiento).count(),
        auth_db.query(EventoAuditoria).count(),
    )
    with pytest.raises(ValorInventarioInvalidoError):
        registrar_ajuste(
            auth_db,
            producto_id=1,
            negocio_id=1,
            usuario_id=1,
            clave="2a2b03ce-30ea-45be-a850-4d0afec8f36b",
            saldo_objetivo=saldo_objetivo,
            motivo="Conteo",
        )
    assert (
        auth_db.get(Producto, 1).stock_actual,
        auth_db.query(OperacionAdministrativa).count(),
        auth_db.query(InventarioMovimiento).count(),
        auth_db.query(EventoAuditoria).count(),
    ) == estado_antes


def test_no_cookie_cannot_read_business_data(client):
    assert client.get("/productos/?negocio_id=1").status_code == 401
    assert client.get("/negocios/1").status_code == 401
    assert client.get("/ventas/?negocio_id=1").status_code == 401
    assert client.get("/ml/estado?negocio_id=1").status_code == 401
    assert client.get("/productos/1").status_code == 401
    assert client.get("/ventas/1").status_code == 401
    assert client.get("/negocios/1/resumen").status_code == 401
    assert client.get("/negocios/1/calendario-operativo").status_code == 401
    assert client.get("/negocios/1/usuarios").status_code == 401
    assert client.post(
        "/importacion/ventas/validar?negocio_id=1",
        files={"archivo": ("ventas.csv", "fecha,producto,cantidad,precio_unitario\n")},
    ).status_code == 401
    assert client.get("/health").status_code in (200, 503)


def test_admin_manages_operational_calendar_and_operator_cannot(client):
    token = login(client)
    payload = {
        "fecha": "2026-12-03",
        "estado": "horario_reducido",
        "minutos_operativos": 240,
    }
    response = client.put(
        "/negocios/1/calendario-operativo/2026-12-03",
        json=payload,
        headers={"X-CSRF-Token": token},
    )
    assert response.status_code == 200, response.text
    assert response.json() == payload

    response = client.put(
        "/negocios/1/calendario-operativo/2026-12-03",
        json={**payload, "estado": "cerrado", "minutos_operativos": None},
        headers={"X-CSRF-Token": token},
    )
    assert response.status_code == 200
    assert client.get("/negocios/1/calendario-operativo").json() == [{
        "fecha": "2026-12-03", "estado": "cerrado", "minutos_operativos": None,
    }]

    token = login(client, "operator")
    assert client.get("/negocios/1/calendario-operativo").status_code == 403
    assert client.put(
        "/negocios/1/calendario-operativo/2026-12-04",
        json={"fecha": "2026-12-04", "estado": "abierto"},
        headers={"X-CSRF-Token": token},
    ).status_code == 403


def test_admin_applies_weekly_calendar_batch_and_audits(client, auth_db):
    token = login(client)
    headers = {"X-CSRF-Token": token}
    payload = {
        "fecha_desde": "2026-12-07",
        "fecha_hasta": "2026-12-20",
        "dias": [
            {"dia_semana": 1, "estado": "cerrado"},
            {"dia_semana": 3, "estado": "abierto"},
        ],
        "minutos_operativos": 300,
    }
    response = client.put(
        "/negocios/1/calendario-operativo/lote",
        json=payload,
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert response.json() == {
        "dias_creados": 4, "dias_actualizados": 0, "dias_omitidos": 0,
    }

    registros = client.get("/negocios/1/calendario-operativo").json()
    assert [item["fecha"] for item in registros] == [
        "2026-12-07",
        "2026-12-09",
        "2026-12-14",
        "2026-12-16",
    ]
    assert registros[0]["estado"] == "cerrado"
    assert registros[0]["minutos_operativos"] is None
    assert registros[1]["estado"] == "abierto"
    assert registros[1]["minutos_operativos"] == 300

    auth_db.expire_all()
    evento = auth_db.query(EventoAuditoria).filter_by(
        accion="aplicar_calendario_operativo_lote"
    ).one()
    assert evento.negocio_id == 1
    assert evento.detalle["creados"] == 4
    assert evento.detalle["dias"] == {"1": "cerrado", "3": "abierto"}

    token = login(client, "operator")
    assert client.put(
        "/negocios/1/calendario-operativo/lote",
        json=payload,
        headers={"X-CSRF-Token": token},
    ).status_code == 403


def test_weekly_calendar_batch_preserves_exceptions_unless_overwrite(client, auth_db):
    token = login(client)
    headers = {"X-CSRF-Token": token}
    assert client.put(
        "/negocios/1/calendario-operativo/2026-12-07",
        json={"fecha": "2026-12-07", "estado": "abierto"},
        headers=headers,
    ).status_code == 200
    lote = {
        "fecha_desde": "2026-12-07",
        "fecha_hasta": "2026-12-07",
        "dias": [{"dia_semana": 1, "estado": "cerrado"}],
    }
    preservado = client.put(
        "/negocios/1/calendario-operativo/lote", json=lote, headers=headers,
    )
    assert preservado.json() == {
        "dias_creados": 0, "dias_actualizados": 0, "dias_omitidos": 1,
    }
    assert client.get("/negocios/1/calendario-operativo").json()[0]["estado"] == "abierto"
    response = client.put(
        "/negocios/1/calendario-operativo/lote",
        json={**lote, "sobrescribir_existentes": True},
        headers=headers,
    )
    assert response.status_code == 200
    assert response.json() == {
        "dias_creados": 0, "dias_actualizados": 1, "dias_omitidos": 0,
    }
    assert client.get("/negocios/1/calendario-operativo").json() == [{
        "fecha": "2026-12-07",
        "estado": "cerrado",
        "minutos_operativos": None,
    }]


def test_weekly_calendar_batch_preserves_minutes_when_payload_omits_them(
    client, auth_db
):
    token = login(client)
    headers = {"X-CSRF-Token": token}
    assert client.put(
        "/negocios/1/calendario-operativo/lote",
        json={
            "fecha_desde": "2026-12-07",
            "fecha_hasta": "2026-12-13",
            "dias": [{"dia_semana": 1, "estado": "abierto"}],
            "minutos_operativos": 480,
        },
        headers=headers,
    ).status_code == 200

    response = client.put(
        "/negocios/1/calendario-operativo/lote",
        json={
            "fecha_desde": "2026-12-07",
            "fecha_hasta": "2026-12-13",
            "dias": [{"dia_semana": 1, "estado": "abierto"}],
            "sobrescribir_existentes": True,
        },
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert client.get("/negocios/1/calendario-operativo").json() == [{
        "fecha": "2026-12-07",
        "estado": "abierto",
        "minutos_operativos": 480,
    }]

    cerrado = client.put(
        "/negocios/1/calendario-operativo/lote",
        json={
            "fecha_desde": "2026-12-07",
            "fecha_hasta": "2026-12-13",
            "dias": [{"dia_semana": 1, "estado": "cerrado"}],
            "sobrescribir_existentes": True,
        },
        headers=headers,
    )
    assert cerrado.status_code == 200
    assert client.get("/negocios/1/calendario-operativo").json() == [{
        "fecha": "2026-12-07",
        "estado": "cerrado",
        "minutos_operativos": None,
    }]


def test_weekly_calendar_batch_validates_range_and_days(client):
    token = login(client)
    headers = {"X-CSRF-Token": token}
    for payload in [
        {
            "fecha_desde": "2026-12-20",
            "fecha_hasta": "2026-12-07",
            "dias": [{"dia_semana": 1, "estado": "abierto"}],
        },
        {
            "fecha_desde": "2026-12-07",
            "fecha_hasta": "2026-12-20",
            "dias": [
                {"dia_semana": 1, "estado": "abierto"},
                {"dia_semana": 1, "estado": "cerrado"},
            ],
        },
        {
            "fecha_desde": "2026-12-07",
            "fecha_hasta": "2026-12-20",
            "dias": [{"dia_semana": 8, "estado": "abierto"}],
        },
        {
            "fecha_desde": "2026-01-01",
            "fecha_hasta": "2027-01-02",
            "dias": [{"dia_semana": 1, "estado": "abierto"}],
        },
        {
            "fecha_desde": "2026-12-07",
            "fecha_hasta": "2026-12-20",
            "dias": [{"dia_semana": 1, "estado": "abierto"}],
            "minutos_operativos": 1441,
        },
    ]:
        assert client.put(
            "/negocios/1/calendario-operativo/lote",
            json=payload,
            headers=headers,
        ).status_code == 422


def test_superadmin_lists_and_manages_business_subscription(client, auth_db):
    token = login(client, "admin")
    assert client.get("/negocios/admin/listado").status_code == 403
    assert client.patch(
        "/negocios/1/suscripcion",
        json={"estado_suscripcion": "suspendido"},
        headers={"X-CSRF-Token": token},
    ).status_code == 403

    client.cookies.clear()
    token = login(client, "super")
    headers = {"X-CSRF-Token": token}
    listado = client.get("/negocios/admin/listado")
    assert listado.status_code == 200, listado.text
    negocio = next(item for item in listado.json() if item["negocio_id"] == 1)
    assert negocio["estado_suscripcion"] == "activo"
    assert negocio["acceso_habilitado"] is True
    assert negocio["total_productos"] >= 2
    assert negocio["total_usuarios"] >= 3

    suspendido = client.patch(
        "/negocios/1/suscripcion",
        json={"estado_suscripcion": "suspendido"},
        headers=headers,
    )
    assert suspendido.status_code == 200, suspendido.text
    assert suspendido.json()["estado_suscripcion"] == "suspendido"
    assert suspendido.json()["acceso_habilitado"] is False

    auth_db.expire_all()
    assert auth_db.get(Negocio, 1).estado_suscripcion == "suspendido"
    evento = auth_db.query(EventoAuditoria).filter_by(
        accion="actualizar_suscripcion", recurso_id=1
    ).one()
    assert evento.detalle["anterior"]["estado_suscripcion"] == "activo"
    assert evento.detalle["nuevo"]["estado_suscripcion"] == "suspendido"

    client.cookies.clear()
    login(client, "admin")
    bloqueado = client.get("/productos/?negocio_id=1")
    assert bloqueado.status_code == 403
    assert bloqueado.json()["detail"] == (
        "Suscripción suspendida o vencida. Contacta al administrador."
    )

    client.cookies.clear()
    token = login(client, "super")
    reactivado = client.patch(
        "/negocios/1/suscripcion",
        json={"estado_suscripcion": "activo"},
        headers={"X-CSRF-Token": token},
    )
    assert reactivado.status_code == 200
    client.cookies.clear()
    login(client, "admin")
    assert client.get("/productos/?negocio_id=1").status_code == 200


def test_expired_subscription_blocks_business_until_vigencia_changes(client, auth_db):
    client.cookies.clear()
    token = login(client, "super")
    vencida = (hoy_negocio() - timedelta(days=1)).isoformat()
    response = client.patch(
        "/negocios/1/suscripcion",
        json={"suscripcion_vence_el": vencida},
        headers={"X-CSRF-Token": token},
    )
    assert response.status_code == 200, response.text
    assert response.json()["suscripcion_vence_el"] == vencida
    assert response.json()["acceso_habilitado"] is False

    client.cookies.clear()
    login(client, "admin")
    assert client.get("/negocios/1/resumen").status_code == 403

    client.cookies.clear()
    token = login(client, "super")
    futura = (hoy_negocio() + timedelta(days=30)).isoformat()
    assert client.patch(
        "/negocios/1/suscripcion",
        json={"suscripcion_vence_el": futura},
        headers={"X-CSRF-Token": token},
    ).status_code == 200
    client.cookies.clear()
    login(client, "admin")
    assert client.get("/negocios/1/resumen").status_code == 200


def test_subscription_update_requires_csrf_and_valid_payload(client):
    token = login(client, "super")
    assert client.patch(
        "/negocios/1/suscripcion",
        json={"estado_suscripcion": "suspendido"},
    ).status_code == 403
    assert client.patch(
        "/negocios/1/suscripcion",
        json={},
        headers={"X-CSRF-Token": token},
    ).status_code == 422
    assert client.patch(
        "/negocios/1/suscripcion",
        json={"estado_suscripcion": None},
        headers={"X-CSRF-Token": token},
    ).status_code == 422
    assert client.patch(
        "/negocios/1/suscripcion",
        json={"estado_suscripcion": "cancelado"},
        headers={"X-CSRF-Token": token},
    ).status_code == 422


def test_operational_calendar_validates_path_and_minutes(client):
    token = login(client)
    assert client.put(
        "/negocios/1/calendario-operativo/2026-12-03",
        json={"fecha": "2026-12-04", "estado": "abierto"},
        headers={"X-CSRF-Token": token},
    ).status_code == 422
    assert client.put(
        "/negocios/1/calendario-operativo/2026-12-03",
        json={"fecha": "2026-12-03", "estado": "abierto", "minutos_operativos": -1},
        headers={"X-CSRF-Token": token},
    ).status_code == 422


def test_admin_confirms_historical_coverage_with_audit_without_changing_sales_or_stock(
    client, auth_db,
):
    token = login(client)
    response = client.post(
        "/negocios/1/cobertura-historica",
        json={"fecha_desde": "2025-01-01", "fecha_hasta": "2025-12-31"},
        headers={"X-CSRF-Token": token},
    )
    assert response.status_code == 201, response.text
    cobertura = response.json()
    assert cobertura["fecha_desde"] == "2025-01-01"
    assert cobertura["fecha_hasta"] == "2025-12-31"
    assert cobertura["estado"] == "confirmada"
    assert cobertura["confirmado_por"] == 1
    assert cobertura["confirmado_en"]
    assert client.get("/negocios/1/cobertura-historica").json() == [cobertura]

    auth_db.expire_all()
    assert auth_db.query(Venta).filter_by(negocio_id=1).count() == 0
    assert auth_db.get(Producto, 1).stock_actual == 10
    evento = auth_db.query(EventoAuditoria).filter_by(
        accion="confirmar_cobertura_historica",
        recurso="cobertura_historica",
        recurso_id=cobertura["cobertura_id"],
    ).one()
    assert evento.usuario_id == 1
    assert evento.negocio_id == 1
    assert evento.detalle == {
        "fecha_desde": "2025-01-01",
        "fecha_hasta": "2025-12-31",
        "estado": "confirmada",
    }


def test_historical_import_starts_with_unknown_coverage(client, auth_db):
    token = login(client)
    response = client.post(
        "/importacion/ventas?negocio_id=1",
        headers={"X-CSRF-Token": token},
        files={"archivo": (
            "ventas.csv",
            "fecha,producto,cantidad,precio_unitario\n2025-01-01,Propio,1,10\n",
        )},
    )
    assert response.status_code == 200, response.text
    assert client.get("/negocios/1/cobertura-historica").json() == []
    assert auth_db.query(CoberturaHistorica).count() == 0


def test_historical_coverage_requires_admin_csrf_and_valid_range(client, auth_db):
    endpoint = "/negocios/1/cobertura-historica"
    payload = {"fecha_desde": "2025-12-31", "fecha_hasta": "2025-01-01"}
    assert client.post(endpoint, json=payload).status_code == 401

    token = login(client, "operator")
    assert client.get(endpoint).status_code == 403
    assert client.post(
        endpoint,
        json={"fecha_desde": "2025-01-01", "fecha_hasta": "2025-12-31"},
        headers={"X-CSRF-Token": token},
    ).status_code == 403

    client.cookies.clear()
    token = login(client)
    assert client.post(
        endpoint,
        json={"fecha_desde": "2025-01-01", "fecha_hasta": "2025-12-31"},
    ).status_code == 403
    assert client.post(
        endpoint, json=payload, headers={"X-CSRF-Token": token},
    ).status_code == 422
    assert client.post(
        endpoint,
        json={
            "fecha_desde": "2025-01-01",
            "fecha_hasta": "2025-12-31",
            "extra": True,
        },
        headers={"X-CSRF-Token": token},
    ).status_code == 422
    assert auth_db.query(CoberturaHistorica).count() == 0
    assert auth_db.query(EventoAuditoria).filter_by(
        accion="confirmar_cobertura_historica"
    ).count() == 0


def test_historical_coverage_hides_foreign_business(client, auth_db):
    token = login(client)
    headers = {"X-CSRF-Token": token}
    endpoint = "/negocios/2/cobertura-historica"
    assert client.get(endpoint).status_code == 404
    assert client.post(
        endpoint,
        json={"fecha_desde": "2025-01-01", "fecha_hasta": "2025-12-31"},
        headers=headers,
    ).status_code == 404
    assert auth_db.query(CoberturaHistorica).count() == 0
    assert auth_db.query(EventoAuditoria).filter_by(
        accion="confirmar_cobertura_historica"
    ).count() == 0


def test_operational_calendar_reuses_row_after_unique_race(monkeypatch):
    from types import SimpleNamespace
    from unittest.mock import MagicMock

    from sqlalchemy.exc import IntegrityError

    from service import negocio_service

    existing = SimpleNamespace(
        calendario_operativo_id=7,
        negocio_id=1,
        fecha=date(2026, 12, 3),
        estado="abierto",
        minutos_operativos=None,
    )
    insercion_query = MagicMock()
    insercion_query.filter_by.return_value.first.return_value = None
    recuperacion_query = MagicMock()
    recuperacion_query.filter_by.return_value.first.return_value = existing
    db = MagicMock()
    db.get.return_value = SimpleNamespace(negocio_id=1)
    db.query.side_effect = [
        insercion_query,
        recuperacion_query,
    ]
    db.flush.side_effect = [IntegrityError("insert", {}, Exception("duplicada")), None]
    evento = MagicMock()
    monkeypatch.setattr(negocio_service, "registrar_evento", evento)

    resultado = negocio_service.guardar_fecha_operativa(
        db,
        negocio_id=1,
        fecha=date(2026, 12, 3),
        datos=negocio_service.CalendarioOperativoUpsert(
            fecha=date(2026, 12, 3), estado="cerrado"
        ),
        usuario_id=1,
    )

    assert resultado is existing
    assert existing.estado == "cerrado"
    db.rollback.assert_called_once()
    db.commit.assert_called_once()
    evento.assert_called_once()
    assert evento.call_args.kwargs["accion"] == "actualizar_calendario_operativo"


def test_login_csrf_and_logout(client, auth_db):
    assert client.post("/auth/login", headers={"Origin": "https://evil.example"},
                       json={"username": "admin", "password": "password-strong-123"}).status_code == 403
    assert client.post("/auth/login", json={"username": "admin", "password": "wrong"}).status_code == 401
    token = login(client)
    assert auth_db.query(EventoAuditoria).filter_by(
        accion="inicio_sesion", usuario_id=1
    ).count() == 1
    assert client.get("/auth/session").json()["negocios"][0]["nombre"] == "Propio"
    assert client.get("/auth/session").json()["es_superadministrador"] is False
    assert client.post("/auth/logout").status_code == 403
    assert client.post("/auth/logout", headers={"X-CSRF-Token": "invalid"}).status_code == 403
    assert client.post("/auth/logout", headers={"X-CSRF-Token": token}).status_code == 200
    assert auth_db.query(EventoAuditoria).filter_by(
        accion="cierre_sesion", usuario_id=1
    ).count() == 1
    assert client.get("/auth/session").status_code == 401


def test_user_changes_own_password_and_other_sessions_are_revoked(
    client, auth_db,
):
    login(client)
    token = login(client)
    abrir_sesion(auth_db, auth_db.get(Usuario, 2))
    assert auth_db.query(Sesion).filter_by(usuario_id=1).count() == 2
    assert auth_db.query(Sesion).filter_by(usuario_id=2).count() == 1

    response = client.post(
        "/auth/change-password",
        headers={"X-CSRF-Token": token},
        json={
            "current_password": "password-strong-123",
            "new_password": "new-password-strong-456",
            "new_password_confirmation": "new-password-strong-456",
        },
    )

    assert response.status_code == 200, response.text
    assert response.json() == {"mensaje": "Contraseña actualizada"}
    assert client.get("/auth/session").status_code == 200
    assert auth_db.query(Sesion).filter_by(usuario_id=1).count() == 1
    assert auth_db.query(Sesion).filter_by(usuario_id=2).count() == 1
    evento = auth_db.query(EventoAuditoria).filter_by(
        accion="cambiar_password", usuario_id=1
    ).one()
    assert evento.recurso == "usuario"
    assert evento.recurso_id == 1
    assert evento.detalle is None

    client.cookies.clear()
    assert client.post("/auth/login", json={
        "username": "admin", "password": "password-strong-123",
    }).status_code == 401
    assert client.post("/auth/login", json={
        "username": "admin", "password": "new-password-strong-456",
    }).status_code == 200


def test_change_password_rejects_wrong_current_password_without_changes(
    client, auth_db,
):
    token = login(client)
    original_hash = auth_db.get(Usuario, 1).password_hash

    response = client.post(
        "/auth/change-password",
        headers={"X-CSRF-Token": token},
        json={
            "current_password": "wrong-current-password",
            "new_password": "new-password-strong-456",
            "new_password_confirmation": "new-password-strong-456",
        },
    )

    assert response.status_code == 400
    auth_db.expire_all()
    assert auth_db.get(Usuario, 1).password_hash == original_hash
    assert auth_db.query(Sesion).filter_by(usuario_id=1).count() == 1
    assert auth_db.query(EventoAuditoria).filter_by(
        accion="cambiar_password"
    ).count() == 0


@pytest.mark.parametrize("payload", [
    {
        "current_password": "password-strong-123",
        "new_password": "short",
        "new_password_confirmation": "short",
    },
    {
        "current_password": "password-strong-123",
        "new_password": "new-password-strong-456",
        "new_password_confirmation": "different-password-789",
    },
])
def test_change_password_validates_new_password(client, auth_db, payload):
    token = login(client)

    response = client.post(
        "/auth/change-password",
        headers={"X-CSRF-Token": token},
        json=payload,
    )

    assert response.status_code == 422
    assert auth_db.query(EventoAuditoria).filter_by(
        accion="cambiar_password"
    ).count() == 0


def test_change_password_requires_session_and_csrf(client, auth_db):
    payload = {
        "current_password": "password-strong-123",
        "new_password": "new-password-strong-456",
        "new_password_confirmation": "new-password-strong-456",
    }
    assert client.post("/auth/change-password", json=payload).status_code == 401
    token = login(client)
    assert client.post("/auth/change-password", json=payload).status_code == 403
    assert client.post(
        "/auth/change-password",
        headers={"X-CSRF-Token": f"{token}-invalid"},
        json=payload,
    ).status_code == 403
    assert auth_db.query(EventoAuditoria).filter_by(
        accion="cambiar_password"
    ).count() == 0


def test_failed_logins_are_limited_without_storing_unknown_names(client, auth_db, monkeypatch):
    from service import auth_service

    for _ in range(6):
        assert client.post("/auth/login", json={
            "username": "unknown", "password": "incorrecta"
        }).status_code == 401
    assert auth_db.query(IntentosLogin).count() == 0

    for _ in range(5):
        assert client.post("/auth/login", json={
            "username": "admin", "password": "incorrecta"
        }).status_code == 401
    assert client.post("/auth/login", json={
        "username": "admin", "password": "password-strong-123"
    }).status_code == 429
    assert auth_db.query(IntentosLogin).one().fallos == 5

    original_clock = auth_service.ahora_utc
    monkeypatch.setattr(
        auth_service, "ahora_utc",
        lambda: original_clock() + timedelta(minutes=16),
    )
    login(client)
    assert auth_db.query(IntentosLogin).one().fallos == 0


def test_expired_or_disabled_session_is_rejected(client, auth_db):
    login(client)
    session = auth_db.query(Sesion).first()
    session.expira = ahora_utc() - timedelta(seconds=1)
    auth_db.commit()
    assert client.get("/auth/session").status_code == 401
    session.expira = ahora_utc() + timedelta(hours=1)
    auth_db.get(Usuario, 1).activo = False
    auth_db.commit()
    assert client.get("/productos/?negocio_id=1").status_code == 401


def test_membership_limits_ids_and_actions(client):
    token = login(client)
    assert client.get("/productos/?negocio_id=1").status_code == 200
    assert client.get("/productos/?negocio_id=2").status_code == 404
    assert client.get("/productos/2").status_code == 404
    assert client.get("/ventas/1").status_code == 404
    assert client.get("/negocios/2/resumen").status_code == 404
    assert client.post("/ml/predecir?negocio_id=2&producto_id=2",
                       headers={"X-CSRF-Token": token}).status_code == 404
    assert client.post("/ml/predecir?negocio_id=1&producto_id=2",
                       headers={"X-CSRF-Token": token}).status_code == 404
    assert client.patch("/productos/1", json={"nombre": "Sin CSRF"}).status_code == 403
    assert client.patch("/productos/1", json={"nombre": "Autorizado"},
                        headers={"X-CSRF-Token": token}).status_code == 200
    assert client.patch("/productos/2", json={"nombre": "Ajeno"},
                        headers={"X-CSRF-Token": token}).status_code == 404


def test_business_summary_counts_only_valid_sales_and_keeps_inactive_products(
    client, auth_db,
):
    inactive_product = auth_db.get(Producto, 3)
    inactive_product.activo = False
    inactive_product.dado_baja_en = datetime(2026, 1, 3)
    inactive_product.dado_baja_por = 1
    inactive_product.motivo_baja = "Fuera de catálogo"
    auth_db.add_all([
        Venta(
            venta_id=2,
            negocio_id=1,
            fecha_hora=datetime(2026, 1, 2),
            total=20,
            estado="vigente",
        ),
        Venta(
            venta_id=3,
            negocio_id=1,
            fecha_hora=datetime(2026, 1, 3),
            total=99,
            estado="anulada",
            anulada_en=datetime(2026, 1, 4),
            anulada_por=1,
            motivo_anulacion="Error de captura",
        ),
    ])
    auth_db.commit()
    login(client)

    response = client.get("/negocios/1/resumen")

    assert response.status_code == 200
    assert response.json()["total_productos"] == 1
    assert response.json()["total_ventas"] == 1
    assert response.json()["ingresos_totales"] == 20


def test_every_write_requires_csrf(client):
    login(client)
    requests = [
        client.post("/productos/", json={"negocio_id": 1, "nombre": "Producto",
                                         "precio_unitario": "10", "stock_actual": 1}),
        client.patch("/productos/1", json={"nombre": "Cambio"}),
        client.post("/productos/1/baja", json={"motivo": "Sin CSRF"}),
        client.post("/ventas/", json={"negocio_id": 1,
                    "detalles": [{"producto_id": 1, "cantidad": 1}]}),
        client.post("/ml/entrenar?negocio_id=1"),
        client.post("/ml/predecir?negocio_id=1&producto_id=1"),
        client.post("/importacion/ventas?negocio_id=1",
                    files={"archivo": ("ventas.csv", "fecha,producto,cantidad\n")}),
        client.post("/negocios/1/usuarios", json={"username": "newuser",
                    "password": "password-strong-123", "rol": "usuario"}),
        client.post("/negocios/1/membresias", json={"username": "operator", "rol": "usuario"}),
        client.patch("/negocios/1/usuarios/2", json={"rol": "administrador"}),
        client.delete("/negocios/1/usuarios/2"),
    ]
    assert [response.status_code for response in requests] == [403] * len(requests)


def test_predecir_todos_exige_sesion_csrf_y_negocio_visible(client):
    assert client.post("/ml/predecir-todos?negocio_id=1").status_code == 401

    csrf = login(client, "operator")
    assert client.post("/ml/predecir-todos?negocio_id=1").status_code == 403
    assert client.post(
        "/ml/predecir-todos?negocio_id=2",
        headers={"X-CSRF-Token": csrf},
    ).status_code == 404
    assert client.post(
        "/ml/predecir-todos?negocio_id=1&horizonte_dias=10",
        headers={"X-CSRF-Token": csrf},
    ).status_code == 422
    assert client.post(
        "/ml/predecir-todos?negocio_id=1&unidad_horizonte=anual",
        headers={"X-CSRF-Token": csrf},
    ).status_code == 422
    assert client.post(
        "/ml/predecir-todos?negocio_id=1&limit=0",
        headers={"X-CSRF-Token": csrf},
    ).status_code == 422

    response = client.post(
        "/ml/predecir-todos?negocio_id=1",
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 200
    cuerpo = response.json()
    assert cuerpo["total"] == 2
    assert cuerpo["omitidos"] == 0
    assert cuerpo["limit"] == 50
    assert {fila["estado"] for fila in cuerpo["resultados"]} == {"sin_datos"}
    assert all(fila["motivo"] for fila in cuerpo["resultados"])


def test_manual_sale_is_atomic_and_operator_can_register_it(client, auth_db):
    token = login(client, "operator")
    headers = {
        "X-CSRF-Token": token,
        "Idempotency-Key": "f9901245-1ae0-4436-8a44-1c943839ccef",
    }
    endpoint = "/ventas/"
    assert client.post(endpoint, json={
        "negocio_id": 1, "detalles": [{"producto_id": 1, "cantidad": 1}]
    }, headers={"X-CSRF-Token": token}).status_code == 428
    assert client.post(endpoint, json={
        "negocio_id": 2, "detalles": [{"producto_id": 2, "cantidad": 1}]
    }, headers=headers).status_code == 404
    assert client.post(endpoint, json={
        "negocio_id": 1, "detalles": [{"producto_id": 2, "cantidad": 1}]
    }, headers=headers).status_code == 409
    assert client.post(endpoint, json={
        "negocio_id": 1, "detalles": [{"producto_id": 1, "cantidad": -1}]
    }, headers=headers).status_code == 422
    assert client.post(endpoint, json={
        "negocio_id": 1, "detalles": [
            {"producto_id": 1, "cantidad": 1}, {"producto_id": 1, "cantidad": 1},
        ]
    }, headers=headers).status_code == 422
    assert client.post(endpoint, json={
        "negocio_id": 1, "detalles": [
            {"producto_id": 1, "cantidad": 2}, {"producto_id": 3, "cantidad": 2},
        ]
    }, headers=headers).status_code == 409
    auth_db.expire_all()
    assert auth_db.get(Producto, 1).stock_actual == 10
    assert auth_db.query(Venta).filter_by(negocio_id=1).count() == 0
    assert auth_db.query(InventarioMovimiento).count() == 0

    response = client.post(endpoint, json={
        "negocio_id": 1, "detalles": [
            {"producto_id": 1, "cantidad": 2}, {"producto_id": 3, "cantidad": 1},
        ]
    }, headers=headers)
    assert response.status_code == 201, response.text
    sale = response.json()
    audit_sale = auth_db.query(EventoAuditoria).filter_by(
        accion="registrar_venta", recurso_id=sale["venta_id"]
    ).one()
    assert audit_sale.usuario_id == 2
    assert audit_sale.detalle == {
        "idempotency_key": "f9901245-1ae0-4436-8a44-1c943839ccef"
    }
    assert client.post(endpoint, json={
        "negocio_id": 1, "detalles": [
            {"producto_id": 1, "cantidad": 2}, {"producto_id": 3, "cantidad": 1},
        ]
    }, headers=headers).json() == sale
    assert client.post(endpoint, json={
        "negocio_id": 1, "detalles": [{"producto_id": 1, "cantidad": 1}]
    }, headers=headers).status_code == 409
    assert sale["total"] == "25.00"
    assert len(sale["detalles"]) == 2
    auth_db.expire_all()
    assert auth_db.get(Venta, sale["venta_id"]).tipo_venta == "actual"
    assert auth_db.get(Producto, 1).stock_actual == 8
    assert auth_db.get(Producto, 3).stock_actual == 0
    assert auth_db.query(VentaDetalle).filter_by(venta_id=sale["venta_id"]).count() == 2
    assert auth_db.query(InventarioMovimiento).filter_by(
        referencia_venta_id=sale["venta_id"]
    ).count() == 2
    assert len(client.get(f"/ventas/{sale['venta_id']}").json()["detalles"]) == 2
    assert len(client.get("/ventas/?negocio_id=1&limit=1&offset=0").json()) == 1
    assert client.get("/ventas/?negocio_id=1&limit=1&offset=1").json() == []
    assert client.delete(f"/ventas/{sale['venta_id']}", headers=headers).status_code == 405
    assert client.post(endpoint, json={
        "negocio_id": 1, "detalles": [{"producto_id": 1, "cantidad": 9}]
    }, headers={**headers, "Idempotency-Key": "a98e6a0d-1f6f-4966-aac8-882853903377"}).status_code == 409
    assert len(client.get("/ventas/?negocio_id=1").json()) == 1


def test_import_preview_validates_without_writing(client, auth_db):
    token = login(client)
    archivo = (
        "fecha,producto,cantidad,precio_unitario\n"
        "2026-09-01,Propio,2,10\n"
        "2026-09-02,Desconocido,1,5\n"
    )
    response = client.post(
        "/importacion/ventas/validar?negocio_id=1",
        headers={"X-CSRF-Token": token},
        files={"archivo": ("ventas.csv", archivo)},
    )
    assert response.status_code == 200, response.text
    assert response.json() == {
        "filas_validas": 2,
        "filas_reconocidas": 1,
        "filas_omitidas": 1,
        "productos_no_reconocidos": ["Desconocido"],
        "fecha_desde": "2026-09-01",
        "fecha_hasta": "2026-09-02",
        "dias": 2,
        "usa_sku": False,
        "filas_posible_duplicado": 0,
        "ejemplos_posible_duplicado": [],
        "muestra": [
            {
                "fila": 2, "fecha": "2026-09-01", "producto": "Propio", "sku": None,
                "cantidad": 2, "precio_unitario": "10",
                "producto_reconocido": True, "motivo": None,
            },
            {
                "fila": 3, "fecha": "2026-09-02", "producto": "Desconocido", "sku": None,
                "cantidad": 1, "precio_unitario": "5",
                "producto_reconocido": False,
                "motivo": "Nombre no coincide con el catálogo",
            },
        ],
    }
    assert auth_db.query(Venta).filter_by(negocio_id=1).count() == 0


@pytest.mark.parametrize("precio", ["NaN", "Infinity", "10.001", "100000000"])
def test_import_rejects_invalid_historical_prices_with_controlled_error(
    client, auth_db, precio,
):
    token = login(client)
    response = client.post(
        "/importacion/ventas?negocio_id=1",
        headers={"X-CSRF-Token": token},
        files={"archivo": (
            "ventas.csv",
            f"fecha,producto,cantidad,precio_unitario\n2026-09-01,Propio,1,{precio}\n",
        )},
    )
    assert response.status_code == 400
    assert "filas inválidas" in response.json()["detail"]
    assert auth_db.query(Venta).filter_by(negocio_id=1).count() == 0
    assert auth_db.get(Producto, 1).stock_actual == 10


def test_import_rejects_historical_ticket_total_outside_numeric_precision(
    client, auth_db,
):
    token = login(client)
    response = client.post(
        "/importacion/ventas?negocio_id=1",
        headers={"X-CSRF-Token": token},
        files={"archivo": (
            "ventas.csv",
            (
                "fecha,producto,cantidad,precio_unitario\n"
                "2026-09-01,Propio,100000000000,0.10\n"
            ),
        )},
    )
    assert response.status_code == 400
    assert "total de una venta histórica" in response.json()["detail"]
    assert auth_db.query(Venta).filter_by(negocio_id=1).count() == 0
    assert auth_db.get(Producto, 1).stock_actual == 10


def test_admin_can_register_manual_history_without_changing_stock(client, auth_db):
    token = login(client)
    headers = {
        "X-CSRF-Token": token,
        "Idempotency-Key": "1d73f54c-1461-4ada-93bd-7c3e8c898174",
    }
    payload = {
        "negocio_id": 1,
        "fecha": "2026-10-15",
        "detalles": [
            {"producto_id": 1, "cantidad": 3, "precio_unitario": "9.50"},
            {"producto_id": 3, "cantidad": 2, "precio_unitario": "4.00"},
        ],
    }
    response = client.post("/ventas/historicas", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    ticket = response.json()
    assert ticket["total"] == "36.50"
    assert client.post("/ventas/historicas", json=payload, headers=headers).json() == ticket
    auth_db.expire_all()
    assert auth_db.get(Venta, ticket["venta_id"]).tipo_venta == "historica"
    assert auth_db.get(Producto, 1).stock_actual == 10
    assert auth_db.get(Producto, 3).stock_actual == 1
    assert auth_db.query(InventarioMovimiento).count() == 0
    event = auth_db.query(EventoAuditoria).filter_by(
        accion="registrar_venta_historica_manual", recurso_id=ticket["venta_id"]
    ).one()
    assert event.detalle["origen"] == "captura_manual"

    client.cookies.clear()
    operator_token = login(client, "operator")
    denied = client.post(
        "/ventas/historicas", json=payload,
        headers={
            "X-CSRF-Token": operator_token,
            "Idempotency-Key": "e9978375-f5e0-4bbe-9c72-283408c79f95",
        },
    )
    assert denied.status_code == 403


def test_admin_manages_product_catalog_and_optional_initial_stock(client, auth_db):
    token = login(client)
    headers = {"X-CSRF-Token": token}
    payload = {
        "negocio_id": 1, "nombre": "Producto nuevo",
        "precio_unitario": "12.50", "stock_actual": 0,
    }
    response = client.post("/productos/", json=payload, headers=headers)
    assert response.status_code == 200, response.text
    product = response.json()
    assert product["stock_actual"] == 0
    assert client.post("/productos/", json=payload, headers=headers).status_code == 409
    assert client.patch(
        f"/productos/{product['producto_id']}",
        json={"nombre": "Producto editado", "precio_unitario": "13.00"},
        headers=headers,
    ).status_code == 200
    assert client.post(
        "/productos/",
        json={**payload, "nombre": "   "},
        headers=headers,
    ).status_code == 422
    response = client.post(
        "/productos/",
        json={**payload, "nombre": "Con saldo", "stock_actual": 7},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    con_saldo = response.json()
    assert con_saldo["stock_actual"] == 7
    movimientos = auth_db.query(InventarioMovimiento).filter_by(
        producto_id=con_saldo["producto_id"]
    ).all()
    assert len(movimientos) == 1
    movimiento = movimientos[0]
    assert movimiento.tipo_movimiento == "entrada"
    assert movimiento.cantidad == 7
    assert movimiento.saldo_anterior == 0
    assert movimiento.saldo_resultante == 7
    assert movimiento.operacion_id is None


def test_create_product_translates_concurrent_unique_constraint_to_409(monkeypatch):
    class ConsultaSinDuplicados:
        def filter(self, *_):
            return self

        def first(self):
            return None

    class DbConConflicto:
        def query(self, *_):
            return ConsultaSinDuplicados()

        def add(self, *_):
            pass

        def flush(self):
            raise IntegrityError(
                "INSERT", {}, Exception(
                    "UNIQUE constraint failed: productos.negocio_id, productos.nombre"
                ),
            )

        def rollback(self):
            pass

    monkeypatch.setattr(productos_router, "exigir_permiso", lambda *_: None)
    with pytest.raises(HTTPException) as error:
        productos_router.crear_producto(
            ProductoCreate(
                negocio_id=1, nombre="Concurrente",
                precio_unitario="10.00", stock_actual=0,
            ),
            DbConConflicto(),
            SimpleNamespace(usuario=SimpleNamespace(usuario_id=1)),
        )
    assert error.value.status_code == 409
    assert error.value.detail == "Ya existe un producto con ese nombre"


def test_patch_product_rejects_stock_actual_and_preserves_name_price_edit(client, auth_db):
    token = login(client)
    headers = {"X-CSRF-Token": token}
    for body in [
        {"stock_actual": 99},
        {"stock_actual": None},
        {"nombre": "Intento con stock", "stock_actual": 99},
    ]:
        assert client.patch("/productos/1", json=body, headers=headers).status_code == 422

    auth_db.expire_all()
    producto = auth_db.get(Producto, 1)
    assert producto.nombre == "Propio"
    assert producto.stock_actual == 10
    assert auth_db.query(EventoAuditoria).filter_by(
        accion="editar_producto", recurso_id=1
    ).count() == 0

    updated = client.patch(
        "/productos/1",
        json={"nombre": "Propio editado", "precio_unitario": "14.50"},
        headers=headers,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["nombre"] == "Propio editado"
    assert updated.json()["precio_unitario"] == "14.50"
    assert updated.json()["stock_actual"] == 10


def test_product_and_sale_delete_routes_are_not_available(client):
    token = login(client)
    headers = {"X-CSRF-Token": token}
    assert client.delete("/productos/1", headers=headers).status_code == 405
    assert client.delete("/ventas/1", headers=headers).status_code == 405


def test_sale_cancellation_restores_all_lines_once_and_keeps_originals(
    client, auth_db,
):
    operator_csrf = login(client, "operator")
    sale_headers = {
        "X-CSRF-Token": operator_csrf,
        "Idempotency-Key": "172e0747-92bb-40fc-9065-f30f06e44b11",
    }
    sale_response = client.post(
        "/ventas/",
        json={
            "negocio_id": 1,
            "detalles": [
                {"producto_id": 1, "cantidad": 2},
                {"producto_id": 3, "cantidad": 1},
            ],
        },
        headers=sale_headers,
    )
    assert sale_response.status_code == 201, sale_response.text
    sale = sale_response.json()

    admin_csrf = login(client)
    baja_headers = {
        "X-CSRF-Token": admin_csrf,
        "Idempotency-Key": "888ed7e0-81f5-4e41-b608-68c66bc66dbc",
    }
    baja = client.post(
        "/productos/1/baja",
        json={"motivo": "  Fin de catálogo  "},
        headers=baja_headers,
    )
    assert baja.status_code == 201, baja.text
    assert baja.json()["producto"]["stock_actual"] == 8
    assert baja.json()["producto"]["activo"] is False
    assert client.post(
        "/productos/1/baja",
        json={"motivo": "Fin de catálogo"},
        headers=baja_headers,
    ).status_code == 200
    assert client.post(
        "/productos/1/baja",
        json={"motivo": "Motivo diferente"},
        headers=baja_headers,
    ).status_code == 409
    assert client.post(
        "/productos/1/baja",
        json={"motivo": "Fin de catálogo"},
        headers={
            **baja_headers,
            "Idempotency-Key": "85b92dd7-f161-49ef-8a64-398280e6f41b",
        },
    ).status_code == 409

    cancellation_headers = {
        "X-CSRF-Token": admin_csrf,
        "Idempotency-Key": "d3546cf3-5fb2-45b0-a69a-bd125c7333f9",
    }
    cancelled = client.post(
        f"/ventas/{sale['venta_id']}/anulacion",
        json={"motivo": "  Ticket capturado por error  "},
        headers=cancellation_headers,
    )
    assert cancelled.status_code == 201, cancelled.text
    body = cancelled.json()
    assert body["estado"] == "anulada"
    assert body["operacion"]["tipo"] == "anulacion_venta"
    assert len(body["lineas_restauradas"]) == 2
    assert "solicitud_sha256" not in body["operacion"]
    replay = client.post(
        f"/ventas/{sale['venta_id']}/anulacion",
        json={"motivo": "Ticket capturado por error"},
        headers=cancellation_headers,
    )
    assert replay.status_code == 200
    assert replay.json() == body
    assert client.post(
        f"/ventas/{sale['venta_id']}/anulacion",
        json={"motivo": "Motivo diferente"},
        headers=cancellation_headers,
    ).status_code == 409
    assert client.post(
        f"/ventas/{sale['venta_id']}/anulacion",
        json={"motivo": "Ticket capturado por error"},
        headers={
            **cancellation_headers,
            "Idempotency-Key": "31526df2-abcb-44fb-8eb1-8e4ed9560840",
        },
    ).status_code == 409

    auth_db.expire_all()
    assert auth_db.get(Producto, 1).stock_actual == 10
    assert auth_db.get(Producto, 1).activo is False
    assert auth_db.get(Producto, 3).stock_actual == 1
    stored_sale = auth_db.get(Venta, sale["venta_id"])
    assert str(stored_sale.total) == sale_response.json()["total"]
    assert len(stored_sale.detalles) == 2
    outputs = auth_db.query(InventarioMovimiento).filter_by(
        referencia_venta_id=sale["venta_id"], tipo_movimiento="salida"
    ).all()
    reversals = auth_db.query(InventarioMovimiento).filter_by(
        referencia_venta_id=sale["venta_id"], tipo_movimiento="reversion_venta"
    ).all()
    assert len(outputs) == len(reversals) == 2
    assert all(m.saldo_anterior is not None and m.saldo_resultante is not None for m in outputs)
    assert len({m.operacion_id for m in reversals}) == 1
    cancellation_audit = auth_db.query(EventoAuditoria).filter_by(
        accion="anular_venta", recurso_id=sale["venta_id"]
    ).one()
    assert cancellation_audit.detalle == {
        "idempotency_key": "d3546cf3-5fb2-45b0-a69a-bd125c7333f9",
        "motivo": "Ticket capturado por error",
        "operacion_id": body["operacion"]["operacion_id"],
    }
    assert "solicitud_sha256" not in cancellation_audit.detalle
    baja_audit = auth_db.query(EventoAuditoria).filter_by(
        accion="dar_baja_producto", recurso_id=1
    ).one()
    assert baja_audit.detalle == {
        "idempotency_key": "888ed7e0-81f5-4e41-b608-68c66bc66dbc",
        "motivo": "Fin de catálogo",
        "operacion_id": baja.json()["operacion"]["operacion_id"],
    }
    assert "solicitud_sha256" not in baja.json()["operacion"]
    assert "solicitud_sha256" not in baja_audit.detalle
    assert auth_db.query(OperacionAdministrativa).filter_by(
        tipo="baja_producto", producto_id=1
    ).count() == 1
    assert auth_db.query(OperacionAdministrativa).filter_by(
        tipo="anulacion_venta", venta_id=sale["venta_id"]
    ).count() == 1


def test_inactive_product_rejects_current_sale_but_accepts_historical(
    client, auth_db,
):
    csrf = login(client)
    baja_headers = {
        "X-CSRF-Token": csrf,
        "Idempotency-Key": "d618d532-960a-42b7-9ae1-3ec9dc16a487",
    }
    before_movements = auth_db.query(InventarioMovimiento).count()
    assert client.post(
        "/productos/1/baja",
        json={"motivo": "Descontinuado"},
        headers=baja_headers,
    ).status_code == 201
    auth_db.expire_all()
    assert auth_db.get(Producto, 1).stock_actual == 10
    assert auth_db.query(InventarioMovimiento).count() == before_movements

    operator_csrf = login(client, "operator")
    current = client.post(
        "/ventas/",
        json={
            "negocio_id": 1,
            "detalles": [{"producto_id": 1, "cantidad": 1}],
        },
        headers={
            "X-CSRF-Token": operator_csrf,
            "Idempotency-Key": "8735467f-4477-4ac7-9fee-dd2ee9c254ad",
        },
    )
    assert current.status_code == 409
    auth_db.expire_all()
    assert auth_db.get(Producto, 1).stock_actual == 10

    admin_csrf = login(client)
    historical = client.post(
        "/ventas/historicas",
        json={
            "negocio_id": 1,
            "fecha": "2026-10-01",
            "detalles": [
                {
                    "producto_id": 1,
                    "cantidad": 3,
                    "precio_unitario": "9.00",
                }
            ],
        },
        headers={
            "X-CSRF-Token": admin_csrf,
            "Idempotency-Key": "d3cb10bb-0346-47d8-b998-558f6c17bb79",
        },
    )
    assert historical.status_code == 201, historical.text
    assert client.post(
        f"/ventas/{historical.json()['venta_id']}/anulacion",
        json={"motivo": "No aplica"},
        headers={
            "X-CSRF-Token": admin_csrf,
            "Idempotency-Key": "41237216-3892-439b-9ee9-668719e34078",
        },
    ).status_code == 409


def test_lifecycle_endpoints_validate_security_keys_and_isolation(client):
    payload = {"motivo": "Control administrativo"}
    assert client.post("/productos/1/baja", json=payload).status_code == 401
    csrf = login(client)
    assert client.post("/productos/1/baja", json=payload).status_code == 403
    assert client.post(
        "/productos/1/baja",
        json=payload,
        headers={"X-CSRF-Token": csrf},
    ).status_code == 428
    assert client.post(
        "/productos/1/baja",
        json=payload,
        headers={"X-CSRF-Token": csrf, "Idempotency-Key": "no-uuid"},
    ).status_code == 422
    headers = {
        "X-CSRF-Token": csrf,
        "Idempotency-Key": "83b9dbf6-61b6-4666-a90f-eccde4b757d7",
    }
    assert client.post("/productos/2/baja", json=payload, headers=headers).status_code == 404
    assert client.post("/productos/999/baja", json=payload, headers=headers).status_code == 404

    operator_csrf = login(client, "operator")
    assert client.post(
        "/productos/1/baja",
        json=payload,
        headers={**headers, "X-CSRF-Token": operator_csrf},
    ).status_code == 403


def test_sale_cancellation_validates_http_security_and_isolation(client):
    operator_csrf = login(client, "operator")
    sale = client.post(
        "/ventas/",
        json={
            "negocio_id": 1,
            "detalles": [{"producto_id": 1, "cantidad": 1}],
        },
        headers={
            "X-CSRF-Token": operator_csrf,
            "Idempotency-Key": "db843cfb-991b-410a-9780-5b6663e65cb6",
        },
    )
    assert sale.status_code == 201, sale.text
    url = f"/ventas/{sale.json()['venta_id']}/anulacion"
    payload = {"motivo": "Error de captura"}
    client.cookies.clear()
    assert client.post(url, json=payload).status_code == 401

    admin_csrf = login(client)
    assert client.post(url, json=payload).status_code == 403
    assert client.post(
        url,
        json=payload,
        headers={"X-CSRF-Token": admin_csrf},
    ).status_code == 428
    assert client.post(
        url,
        json=payload,
        headers={"X-CSRF-Token": admin_csrf, "Idempotency-Key": "no-uuid"},
    ).status_code == 422

    operator_csrf = login(client, "operator")
    headers = {
        "X-CSRF-Token": operator_csrf,
        "Idempotency-Key": "72ab2c10-4887-421d-b8e9-8fa989f229b8",
    }
    assert client.post(url, json=payload, headers=headers).status_code == 403

    admin_csrf = login(client)
    headers["X-CSRF-Token"] = admin_csrf
    assert client.post(
        "/ventas/1/anulacion", json=payload, headers=headers
    ).status_code == 404
    assert client.post(
        "/ventas/999/anulacion", json=payload, headers=headers
    ).status_code == 404


@pytest.mark.parametrize("motivo", ["   ", "x" * 501])
def test_lifecycle_services_reject_invalid_reason_without_writes(auth_db, motivo):
    counts_before = (
        auth_db.query(OperacionAdministrativa).count(),
        auth_db.query(InventarioMovimiento).count(),
        auth_db.query(EventoAuditoria).count(),
    )
    product_before = (
        auth_db.get(Producto, 1).stock_actual,
        auth_db.get(Producto, 1).activo,
    )

    with pytest.raises(ValueError):
        dar_baja_producto(
            auth_db,
            producto_id=1,
            negocio_id=1,
            usuario_id=1,
            clave="573be0e4-c9ae-4496-8be4-f82f3305fd87",
            motivo=motivo,
        )
    with pytest.raises(ValueError):
        anular_venta(
            auth_db,
            venta_id=999,
            negocio_id=1,
            usuario_id=1,
            clave="11cffb94-0fa6-4e9b-829f-e477b728a72e",
            motivo=motivo,
        )

    auth_db.expire_all()
    assert (
        auth_db.query(OperacionAdministrativa).count(),
        auth_db.query(InventarioMovimiento).count(),
        auth_db.query(EventoAuditoria).count(),
    ) == counts_before
    assert (
        auth_db.get(Producto, 1).stock_actual,
        auth_db.get(Producto, 1).activo,
    ) == product_before


def test_historical_sale_integrity_error_returns_409_on_distinct_payload(client, auth_db, monkeypatch):
    from service import ventas_service

    token = login(client)
    headers = {
        "X-CSRF-Token": token,
        "Idempotency-Key": "b2f6c1a3-6a98-4b75-9d88-3f24d4e08a11",
    }
    first_payload = {
        "negocio_id": 1,
        "fecha": "2026-10-15",
        "detalles": [{"producto_id": 1, "cantidad": 2, "precio_unitario": "9.50"}],
    }
    second_payload = {
        "negocio_id": 1,
        "fecha": "2026-10-15",
        "detalles": [{"producto_id": 1, "cantidad": 3, "precio_unitario": "9.50"}],
    }
    first = client.post("/ventas/historicas", json=first_payload, headers=headers)
    assert first.status_code == 201, first.text

    # Misma clave con contenido distinto en el camino normal: 409.
    assert client.post("/ventas/historicas", json=second_payload, headers=headers).status_code == 409

    # Simula carrera: el chequeo previo no ve la fila todavía y db.commit() dispara IntegrityError.
    original_lookup = ventas_service._venta_existente
    calls = {"count": 0}

    def miss_first_lookup(datos, db, clave, huella):
        calls["count"] += 1
        if calls["count"] == 1:
            return None
        return original_lookup(datos, db, clave, huella)

    monkeypatch.setattr(ventas_service, "_venta_existente", miss_first_lookup)
    conflict = client.post("/ventas/historicas", json=second_payload, headers=headers)
    assert conflict.status_code == 409, conflict.text

    calls["count"] = 0
    retry_same = client.post("/ventas/historicas", json=first_payload, headers=headers)
    assert retry_same.status_code == 201, retry_same.text
    assert retry_same.json() == first.json()
    assert auth_db.query(Venta).filter_by(negocio_id=1).count() == 1


def test_operator_cannot_administer_and_admin_cannot_grant_superadmin(client):
    token = login(client, "operator")
    assert client.get("/negocios/1/auditoria").status_code == 403
    assert client.get("/productos/?negocio_id=1").status_code == 200
    assert client.post("/productos/", headers={"X-CSRF-Token": token}, json={
        "negocio_id": 1, "nombre": "No autorizado",
        "precio_unitario": 1, "stock_actual": 0,
    }).status_code == 403
    assert client.post("/importacion/ventas?negocio_id=1",
                       headers={"X-CSRF-Token": token},
                       files={"archivo": ("ventas.csv", "fecha,producto,cantidad,precio_unitario\n")}).status_code == 403
    assert client.post("/importacion/ventas/validar?negocio_id=1",
                       headers={"X-CSRF-Token": token},
                       files={"archivo": ("ventas.csv", "fecha,producto,cantidad,precio_unitario\n")}).status_code == 403
    assert client.post("/negocios/1/usuarios", headers={"X-CSRF-Token": token},
                       json={"username": "newuser", "password": "password-strong-123",
                             "rol": "usuario"}).status_code == 403
    client.cookies.clear()
    token = login(client)
    audit_response = client.get("/negocios/1/auditoria?limit=1&offset=0")
    assert audit_response.status_code == 200
    assert len(audit_response.json()) <= 1
    # Un rol de negocio no puede conceder privilegios de plataforma.
    assert client.post("/negocios/1/usuarios", headers={"X-CSRF-Token": token},
                       json={"username": "newuser", "password": "password-strong-123",
                             "rol": "superadministrador"}).status_code == 422
    assert client.post("/negocios/1/usuarios", headers={"X-CSRF-Token": token},
                       json={"username": "newuser", "password": "password-strong-123",
                             "rol": "usuario"}).status_code == 201
    assert client.patch("/negocios/1/usuarios/2", headers={"X-CSRF-Token": token},
                        json={"rol": "administrador"}).status_code == 200
    assert client.delete("/negocios/1/usuarios/1",
                         headers={"X-CSRF-Token": token}).status_code == 409
    assert client.delete("/negocios/1/usuarios/3",
                         headers={"X-CSRF-Token": token}).status_code == 200


def test_platform_admin_still_requires_membership_and_cannot_grant_platform(client):
    token = login(client, "super")
    sesion = client.get("/auth/session").json()
    assert sesion["es_superadministrador"] is True
    assert sesion["es_admin_plataforma"] is True
    assert client.get("/negocios/2").status_code == 404
    assert client.get("/negocios/2/usuarios").status_code == 404
    assert client.post("/negocios/2/membresias", headers={"X-CSRF-Token": token},
                       json={"username": "super", "rol": "administrador"}).status_code == 404
    assert client.patch("/negocios/1/usuarios/2", headers={"X-CSRF-Token": token},
                        json={"rol": "superadministrador"}).status_code == 422


def test_business_admin_never_gets_platform_access(client, auth_db):
    token = login(client, "admin")
    assert client.get("/auth/session").json()["es_admin_plataforma"] is False
    assert client.get("/negocios/admin/listado").status_code == 403
    assert client.patch("/negocios/2/suscripcion", headers={"X-CSRF-Token": token},
                        json={"estado_suscripcion": "suspendido"}).status_code == 403
    assert client.post("/auth/invitaciones", headers={"X-CSRF-Token": token},
                       json={}).status_code == 403
    # Promover a otra persona a administrador no concede plataforma.
    assert client.patch("/negocios/1/usuarios/2", headers={"X-CSRF-Token": token},
                        json={"rol": "administrador"}).status_code == 200
    auth_db.expire_all()
    assert auth_db.get(Usuario, 2).es_admin_plataforma is False


def test_business_keeps_at_least_one_administrator(client, auth_db):
    token = login(client, "otheradmin")
    # otheradmin es el único administrador del negocio 2 y no puede tocarse a sí mismo.
    assert client.delete("/negocios/2/usuarios/4",
                         headers={"X-CSRF-Token": token}).status_code == 409
    from routers.auth import _administradores_restantes
    assert _administradores_restantes(auth_db, 2, 4) == 0
    assert _administradores_restantes(auth_db, 1, 1) == 1


def test_existing_account_can_join_second_business_only_when_invited(client):
    token = login(client, "otheradmin")
    assert client.get("/productos/?negocio_id=1").status_code == 404
    assert client.post("/negocios/2/membresias", json={"username": "operator", "rol": "usuario"}).status_code == 403
    assert client.post("/negocios/2/membresias", headers={"X-CSRF-Token": token},
                       json={"username": "operator", "rol": "usuario"}).status_code == 201
    assert client.post("/negocios/2/membresias", headers={"X-CSRF-Token": token},
                       json={"username": "operator", "rol": "usuario"}).status_code == 409
    client.cookies.clear()
    login(client, "operator")
    assert {item["negocio_id"] for item in client.get("/auth/session").json()["negocios"]} == {1, 2}
    assert client.get("/productos/?negocio_id=2").status_code == 200
    client.cookies.clear()
    token = login(client, "otheradmin")
    assert client.delete("/negocios/2/usuarios/2").status_code == 403
    assert client.delete("/negocios/2/usuarios/2",
                         headers={"X-CSRF-Token": token}).status_code == 200
    client.cookies.clear()
    login(client, "operator")
    assert client.get("/productos/?negocio_id=2").status_code == 404


def test_bootstrap_is_interactive_and_runs_only_once(monkeypatch):
    import bootstrap_admin

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False},
                           poolclass=StaticPool)
    Base.metadata.create_all(engine)
    monkeypatch.setattr(bootstrap_admin, "SessionLocal", lambda: Session(engine))
    monkeypatch.setattr(bootstrap_admin.sys, "argv",
                        ["bootstrap_admin.py", "--nombre-negocio", "Nuevo"])
    monkeypatch.setattr(bootstrap_admin.sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr("builtins.input", lambda prompt: "First_Admin")
    monkeypatch.setattr(bootstrap_admin, "getpass", lambda prompt: "password-strong-123")
    bootstrap_admin.main()
    with Session(engine) as db:
        user = db.query(Usuario).one()
        assert user.username == "first_admin"
        assert user.password_hash != "password-strong-123"
        assert db.query(Membresia).one().rol == "administrador"
        assert user.es_admin_plataforma is True
    with pytest.raises(SystemExit):
        bootstrap_admin.main()
    engine.dispose()


def test_admin_password_reset_revokes_sessions_without_exposing_secrets(
    monkeypatch, auth_db, capsys
):
    import reset_password

    abrir_sesion(auth_db, auth_db.get(Usuario, 1))
    abrir_sesion(auth_db, auth_db.get(Usuario, 1))
    secret = "replacement-password-456"
    answers = iter([secret, secret])
    monkeypatch.setattr(reset_password, "SessionLocal", lambda: auth_db)
    monkeypatch.setattr(
        reset_password.sys, "argv",
        ["reset_password.py", "--username", "ADMIN"],
    )
    monkeypatch.setattr(reset_password.sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr(reset_password, "getpass", lambda prompt: next(answers))

    reset_password.main()

    auth_db.expire_all()
    usuario = auth_db.get(Usuario, 1)
    assert usuario.password_hash != secret
    assert verificar_password(usuario, secret)
    assert auth_db.query(Sesion).filter_by(usuario_id=1).count() == 0
    evento = auth_db.query(EventoAuditoria).filter_by(
        accion="restablecer_password_administrativo",
        recurso_id=1,
    ).one()
    assert evento.usuario_id is None
    assert evento.detalle is None
    output = capsys.readouterr()
    assert secret not in output.out
    assert secret not in output.err


@pytest.mark.parametrize(
    ("username", "answers", "message"),
    [
        ("missing", ["replacement-password-456"] * 2, "no existe"),
        ("admin", ["short", "short"], "entre 12 y 1024"),
        (
            "admin",
            ["replacement-password-456", "different-password-789"],
            "no coinciden",
        ),
    ],
)
def test_admin_password_reset_rejects_invalid_requests(
    monkeypatch, auth_db, capsys, username, answers, message
):
    import reset_password

    original_hash = auth_db.get(Usuario, 1).password_hash
    monkeypatch.setattr(reset_password, "SessionLocal", lambda: auth_db)
    monkeypatch.setattr(
        reset_password.sys, "argv",
        ["reset_password.py", "--username", username],
    )
    monkeypatch.setattr(reset_password.sys.stdin, "isatty", lambda: True)
    responses = iter(answers)
    monkeypatch.setattr(reset_password, "getpass", lambda prompt: next(responses))

    with pytest.raises(SystemExit):
        reset_password.main()

    assert message in capsys.readouterr().err
    auth_db.expire_all()
    assert auth_db.get(Usuario, 1).password_hash == original_hash
    assert auth_db.query(EventoAuditoria).filter_by(
        accion="restablecer_password_administrativo"
    ).count() == 0
