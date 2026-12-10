"""Invitaciones de alta: permisos, vigencia, consumo atómico y auditoría."""

from datetime import timedelta
from hashlib import sha256

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from core.clock import ahora_utc
from database import get_db
from main import app
from models.db_models import (
    Base,
    EventoAuditoria,
    InvitacionRegistro,
    Membresia,
    Negocio,
    Sesion,
    Usuario,
)
from service.auth_service import hash_password, verificar_password

PASSWORD = "password-strong-123"


@pytest.fixture
def invitations_db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        db.add(Negocio(negocio_id=1, nombre="Propio", estado="activo"))
        db.add_all([
            Usuario(usuario_id=1, username="admin", password_hash=hash_password(PASSWORD)),
            Usuario(usuario_id=2, username="operator", password_hash=hash_password(PASSWORD)),
            Usuario(usuario_id=3, username="super", password_hash=hash_password(PASSWORD),
                    es_admin_plataforma=True),
        ])
        db.add_all([
            Membresia(usuario_id=1, negocio_id=1, rol="administrador"),
            Membresia(usuario_id=2, negocio_id=1, rol="usuario"),
            Membresia(usuario_id=3, negocio_id=1, rol="administrador"),
        ])
        db.commit()
        yield db
    engine.dispose()


@pytest.fixture
def client(invitations_db):
    def override():
        yield invitations_db

    app.dependency_overrides[get_db] = override
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()


def login(client, username="super"):
    response = client.post(
        "/auth/login", json={"username": username, "password": PASSWORD}
    )
    assert response.status_code == 200, response.text
    return response.json()["csrf_token"]


def crear_invitacion(client, csrf, **body):
    response = client.post(
        "/auth/invitaciones", json=body, headers={"X-CSRF-Token": csrf}
    )
    assert response.status_code == 201, response.text
    return response.json()


def activar(client, token, *, username="nuevo.admin", nombre="Negocio Nuevo",
            password=PASSWORD):
    return client.post(
        "/auth/invitaciones/activar",
        json={
            "token": token,
            "nombre_negocio": nombre,
            "username": username,
            "password": password,
        },
    )


def test_crear_invitacion_requires_superadministrator(client, invitations_db):
    assert client.post("/auth/invitaciones", json={}).status_code == 401

    csrf = login(client, "admin")
    assert client.post(
        "/auth/invitaciones", json={}, headers={"X-CSRF-Token": csrf}
    ).status_code == 403
    client.cookies.clear()

    csrf = login(client, "operator")
    assert client.post(
        "/auth/invitaciones", json={}, headers={"X-CSRF-Token": csrf}
    ).status_code == 403
    client.cookies.clear()

    csrf = login(client, "super")
    response = client.post(
        "/auth/invitaciones",
        json={"nombre_negocio_sugerido": "  Mi negocio  ", "horas_vigencia": 24},
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert set(body) == {"token", "expira_en"}
    assert len(body["token"]) >= 32

    invitacion = invitations_db.query(InvitacionRegistro).one()
    assert invitacion.token_hash == sha256(body["token"].encode()).hexdigest()
    assert body["token"] not in invitacion.token_hash
    assert invitacion.nombre_negocio_sugerido == "Mi negocio"
    assert invitacion.creado_por == 3
    evento = invitations_db.query(EventoAuditoria).filter_by(
        accion="crear_invitacion_registro"
    ).one()
    assert evento.usuario_id == 3
    assert evento.recurso_id == invitacion.invitacion_id
    assert body["token"] not in str(evento.detalle)


@pytest.mark.parametrize("horas", [0, 169, "muchas"])
def test_crear_invitacion_rejects_invalid_hours(client, horas):
    csrf = login(client, "super")
    assert client.post(
        "/auth/invitaciones", json={"horas_vigencia": horas},
        headers={"X-CSRF-Token": csrf},
    ).status_code == 422


def test_consultar_invitacion_publica_valida_y_oculta_el_hash(client, invitations_db):
    csrf = login(client, "super")
    creada = crear_invitacion(
        client, csrf, nombre_negocio_sugerido="Sugerido", horas_vigencia=2
    )
    client.cookies.clear()

    response = client.get(f"/auth/invitaciones/{creada['token']}")
    assert response.status_code == 200, response.text
    assert response.json() == {
        "valida": True,
        "nombre_negocio_sugerido": "Sugerido",
        "expira_en": creada["expira_en"],
    }
    assert creada["token"] not in response.text

    assert client.get("/auth/invitaciones/token-inexistente").status_code == 404


def test_consultar_invitacion_expirada_y_usada_devuelve_410(client, invitations_db):
    csrf = login(client, "super")
    creada = crear_invitacion(client, csrf)
    invitacion = invitations_db.query(InvitacionRegistro).one()
    invitacion.expira_en = ahora_utc() - timedelta(seconds=1)
    invitations_db.commit()
    client.cookies.clear()

    expirada = client.get(f"/auth/invitaciones/{creada['token']}")
    assert expirada.status_code == 410
    assert "expir" in expirada.json()["detail"].lower()

    csrf = login(client, "super")
    otra = crear_invitacion(client, csrf)
    client.cookies.clear()
    assert activar(client, otra["token"]).status_code == 200
    client.cookies.clear()

    usada = client.get(f"/auth/invitaciones/{otra['token']}")
    assert usada.status_code == 410
    assert "utiliz" in usada.json()["detail"].lower()


@pytest.mark.parametrize(
    ("payload", "status"),
    [
        ({"password": "corta"}, 422),
        ({"username": "invalido con espacio"}, 422),
        ({"username": "ab"}, 422),
        ({"nombre": "   "}, 422),
        ({"token": "corto"}, 422),
        ({"extra": True}, 422),
    ],
)
def test_activar_validates_payload(client, payload, status):
    csrf = login(client, "super")
    creada = crear_invitacion(client, csrf)
    client.cookies.clear()
    body = {
        "token": creada["token"],
        "nombre_negocio": "Negocio Nuevo",
        "username": "nuevo.admin",
        "password": PASSWORD,
        **payload,
    }
    response = client.post("/auth/invitaciones/activar", json=body)
    assert response.status_code == status, response.text
    invitacion = client.get(f"/auth/invitaciones/{creada['token']}")
    assert invitacion.status_code == 200


def test_activar_crea_negocio_administrador_sesion_y_auditoria(
    client, invitations_db,
):
    csrf = login(client, "super")
    creada = crear_invitacion(
        client, csrf, nombre_negocio_sugerido="Sugerido"
    )
    client.cookies.clear()

    response = activar(
        client, creada["token"], username="  Nuevo.Admin  ", nombre="  Negocio Nuevo  "
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["usuario"]["username"] == "nuevo.admin"
    assert body["csrf_token"]
    assert [negocio["nombre"] for negocio in body["negocios"]] == ["Negocio Nuevo"]
    assert body["negocios"][0]["rol"] == "administrador"
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie
    assert "samesite=strict" in cookie

    invitations_db.expire_all()
    usuario = invitations_db.query(Usuario).filter_by(username="nuevo.admin").one()
    assert verificar_password(usuario, PASSWORD)
    negocio = invitations_db.query(Negocio).filter_by(
        nombre="Negocio Nuevo"
    ).one()
    assert negocio.nombre == "Negocio Nuevo"
    assert negocio.estado == "activo"
    membresia = invitations_db.query(Membresia).filter_by(
        usuario_id=usuario.usuario_id, negocio_id=negocio.negocio_id
    ).one()
    assert membresia.rol == "administrador"
    assert invitations_db.query(Sesion).filter_by(usuario_id=usuario.usuario_id).count() == 1
    invitacion = invitations_db.query(InvitacionRegistro).one()
    assert invitacion.usado_en is not None
    assert invitacion.negocio_creado_id == negocio.negocio_id
    evento = invitations_db.query(EventoAuditoria).filter_by(
        accion="activar_invitacion_registro"
    ).one()
    assert evento.usuario_id == usuario.usuario_id
    assert evento.negocio_id == negocio.negocio_id
    assert creada["token"] not in str(evento.detalle)

    # La sesión creada ya puede consultar el negocio.
    assert client.get("/auth/session").status_code == 200

    # Segundo intento con el mismo token: sin efectos y sin duplicados.
    segundo = activar(client, creada["token"])
    assert segundo.status_code == 410
    assert client.get(f"/auth/invitaciones/{creada['token']}").status_code == 410
    invitations_db.expire_all()
    assert invitations_db.query(Usuario).filter_by(username="nuevo.admin").count() == 1
    assert invitations_db.query(Negocio).count() == 2
    assert invitations_db.query(Membresia).filter_by(rol="administrador").count() == 3


def test_activar_username_existente_no_consume_la_invitacion(
    client, invitations_db,
):
    csrf = login(client, "super")
    creada = crear_invitacion(client, csrf)
    client.cookies.clear()

    conflict = activar(client, creada["token"], username="admin")
    assert conflict.status_code == 409
    assert client.get(f"/auth/invitaciones/{creada['token']}").status_code == 200

    invitations_db.expire_all()
    invitacion = invitations_db.query(InvitacionRegistro).one()
    assert invitacion.usado_en is None
    assert invitacion.negocio_creado_id is None
    assert invitations_db.query(Usuario).count() == 3

    # El mismo token sigue siendo utilizable con un username libre.
    assert activar(client, creada["token"], username="libre").status_code == 200


def test_token_no_se_reutiliza_en_activaciones_consecutivas(client, invitations_db):
    csrf = login(client, "super")
    creada = crear_invitacion(client, csrf)
    client.cookies.clear()

    primera = activar(client, creada["token"], username="primero")
    segunda = activar(client, creada["token"], username="segundo")
    assert primera.status_code == 200
    assert segunda.status_code == 410
    invitations_db.expire_all()
    assert invitations_db.query(Usuario).filter_by(username="segundo").count() == 0
    assert invitations_db.query(Negocio).count() == 2


def test_activar_token_inexistente_devuelve_404_sin_efectos(client, invitations_db):
    response = activar(client, "token-que-no-existe-1234567890")
    assert response.status_code == 404
    assert invitations_db.query(Negocio).count() == 1
    assert invitations_db.query(Usuario).count() == 3
