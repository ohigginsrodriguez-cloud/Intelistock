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


def test_rol_plataforma_conserva_acceso_efectivo_sin_ampliarlo():
    with esquema_temporal() as (config, engine):
        command.upgrade(config, "20261207_18")
        with engine.begin() as connection:
            connection.execute(text(
                "INSERT INTO negocios (negocio_id, nombre, estado) VALUES "
                "(1, 'Uno', 'activo'), (2, 'Dos', 'activo')"
            ))
            connection.execute(text(
                "INSERT INTO usuarios (usuario_id, username, password_hash, activo) VALUES "
                "(1, 'raiz', 'x', true), (2, 'admin', 'x', true), (3, 'cajero', 'x', true)"
            ))
            connection.execute(text(
                "INSERT INTO membresias (usuario_id, negocio_id, rol) VALUES "
                "(1, 1, 'superadministrador'), (2, 2, 'administrador'), (3, 2, 'usuario')"
            ))

        command.upgrade(config, "20261209_19")
        with engine.connect() as connection:
            flags = dict(connection.execute(text(
                "SELECT username, es_admin_plataforma FROM usuarios"
            )).all())
            roles = connection.execute(text(
                "SELECT usuario_id, rol FROM membresias ORDER BY usuario_id"
            )).all()
        assert flags == {"raiz": True, "admin": False, "cajero": False}
        assert [tuple(fila) for fila in roles] == [
            (1, "administrador"), (2, "administrador"), (3, "usuario"),
        ]
        with pytest.raises(IntegrityError), engine.begin() as connection:
            connection.execute(text(
                "UPDATE membresias SET rol = 'superadministrador' WHERE usuario_id = 2"
            ))

        command.downgrade(config, "20261207_18")
        with engine.connect() as connection:
            assert connection.execute(text(
                "SELECT rol FROM membresias WHERE usuario_id = 1"
            )).scalar_one() == "superadministrador"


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
