from fastapi.testclient import TestClient

import main
from database import get_db


def test_root_and_single_api():
    with TestClient(main.app) as client:
        assert client.get("/").status_code == 200
        assert client.get("/negocios/1/productos").status_code == 404


def test_readiness_reports_database_failure(monkeypatch):
    monkeypatch.setattr(main, "db_is_available", lambda: False)
    with TestClient(main.app) as client:
        response = client.get("/health")
    assert response.status_code == 503
    assert response.json()["database"] == "disconnected"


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
