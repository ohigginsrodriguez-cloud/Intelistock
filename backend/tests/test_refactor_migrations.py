"""Migraciones de la refactorización sobre PostgreSQL en esquemas temporales."""

import os
from contextlib import contextmanager
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError


@contextmanager
def esquema_temporal():
    url = os.getenv("DATABASE_URL")
    if not url or not url.startswith("postgresql+"):
        pytest.skip("Requiere DATABASE_URL con PostgreSQL")
    schema = f"test_refactor_{uuid4().hex}"
    admin_engine = create_engine(url)
    scoped_url = make_url(url).update_query_dict({"options": f"-csearch_path={schema}"})
    with admin_engine.begin() as connection:
        connection.execute(text(f"CREATE SCHEMA {schema}"))
    previous_url = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = scoped_url.render_as_string(hide_password=False)
    engine = create_engine(scoped_url)
    try:
        yield Config("alembic.ini"), engine
    finally:
        engine.dispose()
        if previous_url is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous_url
        with admin_engine.begin() as connection:
            connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin_engine.dispose()


def _datos_roles(engine):
    with engine.begin() as connection:
        connection.execute(text(
            "INSERT INTO negocios (negocio_id, nombre, estado) VALUES "
            "(1, 'Inicial', 'activo'), (2, 'Aprovisionado', 'activo'), (3, 'Otro', 'activo')"
        ))
        connection.execute(text(
            "INSERT INTO usuarios (usuario_id, username, password_hash, activo) VALUES "
            "(1, 'raiz', 'x', true), (2, 'dueno', 'x', true), (3, 'admin', 'x', true)"
        ))
        connection.execute(text(
            "INSERT INTO membresias (usuario_id, negocio_id, rol) VALUES "
            "(1, 1, 'superadministrador'), (2, 2, 'superadministrador'), (3, 3, 'administrador')"
        ))
        connection.execute(text(
            "INSERT INTO eventos_auditoria (fecha_hora, negocio_id, accion, recurso, recurso_id) "
            "VALUES ('2026-01-01', 2, 'provisionar_negocio', 'negocio', 2)"
        ))


def _estado(engine):
    with engine.connect() as connection:
        flags = dict(connection.execute(text(
            "SELECT username, es_admin_plataforma FROM usuarios"
        )).all())
        eventos = {
            (fila[0], fila[1]) for fila in connection.execute(text(
                "SELECT accion, recurso_id FROM eventos_auditoria "
                "WHERE accion LIKE 'migracion_admin_plataforma%'"
            ))
        }
        roles = {fila[0] for fila in connection.execute(text("SELECT DISTINCT rol FROM membresias"))}
    return flags, eventos, roles


def test_rol_plataforma_excluye_duenos_aprovisionados_y_audita_la_decision(monkeypatch):
    monkeypatch.delenv("INTELISTOCK_PLATFORM_ADMINS", raising=False)
    with esquema_temporal() as (config, engine):
        command.upgrade(config, "20261207_18")
        _datos_roles(engine)
        command.upgrade(config, "20261209_19")
        flags, eventos, roles = _estado(engine)
        # El dueño aprovisionado tenía el rol solo como dueño de su negocio.
        assert flags == {"raiz": True, "dueno": False, "admin": False}
        assert eventos == {
            ("migracion_admin_plataforma", 1),
            ("migracion_admin_plataforma_excluido", 2),
        }
        assert roles == {"administrador"}
        with pytest.raises(IntegrityError), engine.begin() as connection:
            connection.execute(text(
                "UPDATE membresias SET rol = 'superadministrador' WHERE usuario_id = 3"
            ))
        command.downgrade(config, "20261207_18")
        with engine.connect() as connection:
            assert connection.execute(text(
                "SELECT rol FROM membresias WHERE usuario_id = 1"
            )).scalar_one() == "superadministrador"


def _columnas_usuarios(engine) -> set[str]:
    with engine.connect() as connection:
        return {
            fila[0] for fila in connection.execute(text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_name = 'usuarios' AND table_schema = current_schema()"
            ))
        }


def test_rol_plataforma_respeta_lista_explicita(monkeypatch):
    monkeypatch.setenv("INTELISTOCK_PLATFORM_ADMINS", " Dueno , admin ")
    with esquema_temporal() as (config, engine):
        command.upgrade(config, "20261207_18")
        _datos_roles(engine)
        command.upgrade(config, "20261209_19")
        flags, eventos, _ = _estado(engine)
        assert flags == {"raiz": False, "dueno": True, "admin": True}
        assert ("migracion_admin_plataforma_excluido", 1) in eventos
        assert ("migracion_admin_plataforma", 3) in eventos


@pytest.mark.parametrize("lista", ["raiz,fantasma", " , ", "inexistente"])
def test_rol_plataforma_rechaza_listas_invalidas_o_parciales_sin_cambios(monkeypatch, lista):
    monkeypatch.setenv("INTELISTOCK_PLATFORM_ADMINS", lista)
    with esquema_temporal() as (config, engine):
        command.upgrade(config, "20261207_18")
        _datos_roles(engine)
        with pytest.raises(RuntimeError):
            command.upgrade(config, "20261209_19")
        # La migración es transaccional: no queda ni la columna ni roles convertidos.
        assert "es_admin_plataforma" not in _columnas_usuarios(engine)
        with engine.connect() as connection:
            assert connection.execute(text(
                "SELECT rol FROM membresias WHERE usuario_id = 1"
            )).scalar_one() == "superadministrador"


def test_rol_plataforma_falla_cerrado_si_varias_cuentas_son_candidatas(monkeypatch):
    monkeypatch.delenv("INTELISTOCK_PLATFORM_ADMINS", raising=False)
    with esquema_temporal() as (config, engine):
        command.upgrade(config, "20261207_18")
        _datos_roles(engine)
        with engine.begin() as connection:
            # Un superadministrador de negocio asignó ese rol a otra cuenta.
            connection.execute(text(
                "UPDATE membresias SET rol = 'superadministrador' WHERE usuario_id = 3"
            ))
        with pytest.raises(RuntimeError, match="INTELISTOCK_PLATFORM_ADMINS"):
            command.upgrade(config, "20261209_19")
        assert "es_admin_plataforma" not in _columnas_usuarios(engine)


def test_rol_plataforma_no_concede_si_solo_hay_duenos_aprovisionados(monkeypatch):
    monkeypatch.delenv("INTELISTOCK_PLATFORM_ADMINS", raising=False)
    with esquema_temporal() as (config, engine):
        command.upgrade(config, "20261207_18")
        _datos_roles(engine)
        with engine.begin() as connection:
            connection.execute(text("DELETE FROM membresias WHERE usuario_id = 1"))
        command.upgrade(config, "20261209_19")
        flags, eventos, _ = _estado(engine)
        # Cerrado: nadie conserva acceso global por evitar el bloqueo.
        assert not any(flags.values())
        assert eventos == {("migracion_admin_plataforma_excluido", 2)}


def test_rol_plataforma_instalacion_limpia_sin_administradores(monkeypatch):
    monkeypatch.delenv("INTELISTOCK_PLATFORM_ADMINS", raising=False)
    with esquema_temporal() as (config, engine):
        command.upgrade(config, "20261209_19")
        flags, eventos, _ = _estado(engine)
        assert flags == {} and eventos == set()


def test_origen_de_ventas_distingue_tickets_de_agregados():
    with esquema_temporal() as (config, engine):
        command.upgrade(config, "20261209_19")
        with engine.begin() as connection:
            connection.execute(text(
                "INSERT INTO negocios (negocio_id, nombre, estado) VALUES (1, 'Uno', 'activo')"
            ))
            connection.execute(text(
                "INSERT INTO usuarios (usuario_id, username, password_hash, activo) "
                "VALUES (1, 'admin', 'x', true)"
            ))
            connection.execute(text(
                "INSERT INTO ventas (venta_id, negocio_id, fecha_hora, total, tipo_venta, "
                "idempotency_key) VALUES "
                "(1, 1, '2026-01-01', 10, 'actual', '11111111-1111-4111-8111-111111111111'),"
                "(2, 1, '2026-01-01', 10, 'actual', NULL),"
                "(3, 1, '2026-01-01', 10, 'historica', '22222222-2222-4222-8222-222222222222'),"
                "(4, 1, '2026-01-01', 10, 'historica', NULL)"
            ))
            connection.execute(text(
                "INSERT INTO eventos_auditoria (fecha_hora, usuario_id, negocio_id, accion, "
                "recurso, recurso_id) VALUES ('2026-01-01', 1, 1, 'registrar_venta', 'venta', 1)"
            ))
        command.upgrade(config, "20261209_21")
        with engine.connect() as connection:
            filas = connection.execute(text(
                "SELECT venta_id, origen, registrada_por FROM ventas ORDER BY venta_id"
            )).all()
        assert [tuple(fila) for fila in filas] == [
            (1, "caja", 1), (2, "legado", None),
            (3, "captura_manual", None), (4, "importacion", None),
        ]
        command.downgrade(config, "20261209_19")
