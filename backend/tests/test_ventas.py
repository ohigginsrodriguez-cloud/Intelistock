"""Las ventas nunca se borran: solo se anulan con motivo y auditoría."""

from fastapi.testclient import TestClient

import main
from service import ventas_service


def test_no_existe_borrado_fisico_de_ventas():
    assert not hasattr(ventas_service, "eliminar_venta")
    rutas = {
        (metodo, ruta.path)
        for ruta in main.app.routes
        for metodo in getattr(ruta, "methods", set())
    }
    assert not any(metodo == "DELETE" and path.startswith("/ventas") for metodo, path in rutas)
    with TestClient(main.app) as client:
        assert client.delete("/ventas/1").status_code in (401, 405)
