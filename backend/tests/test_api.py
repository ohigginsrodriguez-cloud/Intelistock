import logging

from fastapi.testclient import TestClient

import main
from database import get_db


def test_root_and_single_api():
    with TestClient(main.app) as client:
        response = client.get("/")
        assert response.status_code == 200
        assert response.headers["Server-Timing"].startswith("api;dur=")
        missing = client.get("/negocios/1/productos")
        assert missing.status_code == 404
        assert missing.headers["Server-Timing"].startswith("api;dur=")
        assert len(missing.headers["X-Request-ID"]) == 32
        propio = client.get("/", headers={"X-Request-ID": "proxy-abc-12345"})
        assert propio.headers["X-Request-ID"] == "proxy-abc-12345"
        inseguro = client.get("/", headers={"X-Request-ID": "bad id\nx"})
        assert inseguro.headers["X-Request-ID"] != "bad id\nx"


def test_request_log_uses_route_template_without_query_or_cookie(caplog):
    with (
        caplog.at_level(logging.INFO, logger="uvicorn.error"),
        TestClient(main.app) as client,
    ):
        client.cookies.set("intelistock_session", "private-cookie")
        client.get("/negocios/12345", params={"secret": "private-query"})
    lines = [
        record.message.split(" ", 2)[2]  # descarta el request_id aleatorio
        for record in caplog.records
        if record.message.startswith("http request_id=")
    ]
    assert lines
    assert "route=/negocios/{negocio_id}" in lines[-1]
    assert "12345" not in lines[-1]
    assert "private-query" not in lines[-1]
    assert "private-cookie" not in lines[-1]


def test_liveness_does_not_query_database(monkeypatch):
    def unexpected_database_check():
        raise AssertionError("liveness must not query PostgreSQL")

    monkeypatch.setattr(main, "db_is_available", unexpected_database_check)
    with TestClient(main.app) as client:
        response = client.get("/live")
    assert response.status_code == 200
    assert response.json() == {"status": "alive"}


def test_readiness_reports_database_health(monkeypatch):
    monkeypatch.setattr(main, "db_is_available", lambda: True)
    with TestClient(main.app) as client:
        response = client.get("/ready")
    assert response.status_code == 200
    assert response.json() == {"status": "ready", "database": "connected"}


def test_readiness_reports_database_failure(monkeypatch):
    monkeypatch.setattr(main, "db_is_available", lambda: False)
    with TestClient(main.app) as client:
        response = client.get("/ready")
    assert response.status_code == 503
    assert response.json() == {"status": "not_ready", "database": "disconnected"}


def test_health_keeps_database_failure_contract(monkeypatch):
    monkeypatch.setattr(main, "db_is_available", lambda: False)
    with TestClient(main.app) as client:
        response = client.get("/health")
    assert response.status_code == 503
    assert response.json() == {"status": "degraded", "database": "disconnected"}


def test_ml_predecir_todos_existe_en_openapi():
    operaciones = main.app.openapi()["paths"]["/ml/predecir-todos"]
    assert "post" in operaciones


def test_unexpected_error_does_not_expose_details():
    def broken_db():
        raise RuntimeError("sensitive-database-information")

    main.app.dependency_overrides[get_db] = broken_db
    try:
        with TestClient(main.app, raise_server_exceptions=False) as client:
            response = client.get("/productos/?negocio_id=1")
        assert response.status_code == 500
        assert "sensitive-database-information" not in response.text
    finally:
        main.app.dependency_overrides.clear()
