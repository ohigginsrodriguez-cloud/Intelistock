"""Migración del piloto sobre PostgreSQL, aislada en un esquema temporal."""

import os
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError


@pytest.fixture
def migrated_inventory_schema():
    url = os.getenv("DATABASE_URL")
    if not url or not url.startswith("postgresql+"):
        pytest.skip("Requiere DATABASE_URL con PostgreSQL")

    schema = f"test_inventory_migration_{uuid4().hex}"
    admin_engine = create_engine(url)
    scoped_url = make_url(url).update_query_dict(
        {"options": f"-csearch_path={schema}"}
    )
    with admin_engine.begin() as connection:
        connection.execute(text(f"CREATE SCHEMA {schema}"))

    previous_url = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = scoped_url.render_as_string(hide_password=False)
    config = Config("alembic.ini")
    engine = create_engine(scoped_url)
    try:
        command.upgrade(config, "20261204_12")
        with engine.begin() as connection:
            connection.execute(text("""
                INSERT INTO negocios (negocio_id, nombre, estado)
                VALUES (1, 'Demo', 'activo')
            """))
            connection.execute(text("""
                INSERT INTO usuarios (usuario_id, username, password_hash, activo)
                VALUES (1, 'admin', 'hash-de-prueba', true)
            """))
            connection.execute(text("""
                INSERT INTO productos (
                    producto_id, negocio_id, nombre, precio_unitario, stock_actual
                ) VALUES
                    (1, 1, 'Con stock', 10, 7),
                    (2, 1, 'Histórico', 5, 0)
            """))
            connection.execute(text("""
                INSERT INTO ventas (venta_id, negocio_id, fecha_hora, total)
                VALUES
                    (1, 1, '2026-12-01', 10),
                    (2, 1, '2026-11-01', 5)
            """))
            # La cantidad negativa representa un legado que no debe reescribirse.
            connection.execute(text("""
                INSERT INTO inventario_movimientos (
                    movimiento_id, producto_id, tipo_movimiento, cantidad,
                    fecha_hora, referencia_venta_id
                ) VALUES (1, 1, 'salida', -1, '2026-12-01', 1)
            """))

        command.upgrade(config, "head")
        yield engine, config
    finally:
        engine.dispose()
        if previous_url is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous_url
        with admin_engine.begin() as connection:
            connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin_engine.dispose()


def test_backfill_preserva_saldos_y_clasifica_ventas(migrated_inventory_schema):
    engine, _ = migrated_inventory_schema
    with engine.connect() as connection:
        productos = connection.execute(text("""
            SELECT producto_id, stock_actual, activo
            FROM productos
            ORDER BY producto_id
        """)).all()
        ventas = connection.execute(text("""
            SELECT venta_id, tipo_venta, estado
            FROM ventas
            ORDER BY venta_id
        """)).all()
        movimiento = connection.execute(text("""
            SELECT cantidad, saldo_anterior, saldo_resultante, operacion_id
            FROM inventario_movimientos
            WHERE movimiento_id = 1
        """)).one()

    assert productos == [(1, 7, True), (2, 0, True)]
    assert ventas == [(1, "actual", "vigente"), (2, "historica", "vigente")]
    assert movimiento == (-1, None, None, None)


def test_checks_aplican_a_filas_nuevas(migrated_inventory_schema):
    engine, _ = migrated_inventory_schema
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(text("""
            INSERT INTO inventario_movimientos (
                producto_id, tipo_movimiento, cantidad, fecha_hora
            ) VALUES (1, 'entrada', -1, '2026-12-02')
        """))

    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(text("""
            INSERT INTO operaciones_administrativas (
                negocio_id, tipo, idempotency_key, solicitud_sha256,
                motivo, usuario_id, fecha_hora, venta_id
            ) VALUES (
                1, 'entrada', '00000000-0000-0000-0000-000000000001',
                :hash, 'Referencia inválida', 1, '2026-12-02', 1
            )
        """), {"hash": "a" * 64})

    with engine.begin() as connection:
        connection.execute(text("""
            INSERT INTO inventario_movimientos (
                producto_id, tipo_movimiento, cantidad, fecha_hora,
                saldo_anterior, saldo_resultante
            ) VALUES (1, 'entrada', 1, '2026-12-02', NULL, NULL)
        """))

    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(text("""
            INSERT INTO inventario_movimientos (
                producto_id, tipo_movimiento, cantidad, fecha_hora,
                saldo_anterior, saldo_resultante
            ) VALUES (1, 'entrada', 1, '2026-12-02', 7, NULL)
        """))

    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(text("""
            INSERT INTO inventario_movimientos (
                producto_id, tipo_movimiento, cantidad, fecha_hora,
                saldo_anterior, saldo_resultante
            ) VALUES (1, 'entrada', 1, '2026-12-02', -1, 0)
        """))


@pytest.mark.parametrize("motivo", [None, "   "])
def test_operacion_rechaza_motivo_nulo_o_vacio(
    migrated_inventory_schema,
    motivo,
):
    engine, _ = migrated_inventory_schema
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(text("""
            INSERT INTO operaciones_administrativas (
                negocio_id, tipo, idempotency_key, solicitud_sha256,
                motivo, usuario_id, fecha_hora, producto_id
            ) VALUES (
                1, 'entrada', '00000000-0000-0000-0000-000000000002',
                :hash, :motivo, 1, '2026-12-02', 1
            )
        """), {"hash": "a" * 64, "motivo": motivo})


def test_venta_historica_no_puede_anularse(migrated_inventory_schema):
    engine, _ = migrated_inventory_schema
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(text("""
            UPDATE ventas
            SET estado = 'anulada',
                anulada_en = '2026-12-02',
                anulada_por = 1,
                motivo_anulacion = 'Error de captura'
            WHERE venta_id = 2
        """))


def test_downgrade_retorna_al_head_anterior(migrated_inventory_schema):
    engine, config = migrated_inventory_schema
    command.downgrade(config, "20261204_12")
    inspector = inspect(engine)
    assert "operaciones_administrativas" not in inspector.get_table_names()
    assert "activo" not in {
        column["name"] for column in inspector.get_columns("productos")
    }
    assert "tipo_venta" not in {
        column["name"] for column in inspector.get_columns("ventas")
    }
