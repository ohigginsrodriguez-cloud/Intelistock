"""Retirada de umbrales de stock sobre PostgreSQL en un esquema temporal."""

import os
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import make_url


def test_upgrade_y_downgrade_retirada_stock_minimo():
    url = os.getenv("DATABASE_URL")
    if not url or not url.startswith("postgresql+"):
        pytest.skip("Requiere DATABASE_URL con PostgreSQL")

    schema = f"test_drop_stock_alerts_{uuid4().hex}"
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
        command.upgrade(config, "20261207_15")
        with engine.begin() as connection:
            connection.execute(text("""
                INSERT INTO negocios (negocio_id, nombre, estado)
                VALUES (1, 'Demo', 'activo')
            """))
            connection.execute(text("""
                INSERT INTO productos (
                    producto_id, negocio_id, nombre, precio_unitario,
                    stock_actual, stock_minimo
                ) VALUES (1, 1, 'Café', 12.50, 7, 3)
            """))

        command.upgrade(config, "20261207_16")
        columns = {column["name"] for column in inspect(engine).get_columns("productos")}
        assert "stock_minimo" not in columns
        with engine.connect() as connection:
            producto = connection.execute(text("""
                SELECT producto_id, negocio_id, nombre, precio_unitario, stock_actual
                FROM productos WHERE producto_id = 1
            """)).one()
        assert tuple(producto) == (1, 1, "Café", 12.50, 7)

        command.downgrade(config, "20261207_15")
        columns = {column["name"] for column in inspect(engine).get_columns("productos")}
        assert "stock_minimo" in columns
        with engine.connect() as connection:
            assert connection.execute(
                text("SELECT stock_minimo FROM productos WHERE producto_id = 1")
            ).scalar_one() == 0
    finally:
        engine.dispose()
        if previous_url is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous_url
        with admin_engine.begin() as connection:
            connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin_engine.dispose()
