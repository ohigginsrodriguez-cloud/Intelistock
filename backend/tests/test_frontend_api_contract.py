"""Paridad entre los endpoints usados por la UI y las rutas reales de FastAPI."""

import re
from pathlib import Path

from main import app

API_JS = Path(__file__).resolve().parents[2] / "frontend" / "src" / "routes" / "api.js"

_CALL = re.compile(r"request\(\s*([`'\"])(.*?)\1", re.DOTALL)
_ARCHIVO = re.compile(r"enviarArchivo\(\s*'([^']+)'")
_DYNAMIC = re.compile(r"\$\{[^}]*\}")


def _normalizar(path: str) -> str:
    path = path.split("?", 1)[0]
    path = _DYNAMIC.sub("{}", path)
    # Un placeholder pegado a texto literal (p. ej. `${suffix}`) es una query, no un path param.
    return re.sub(r"(?<!/)\{\}", "", path)


def _rutas_backend() -> set[tuple[str, str]]:
    rutas = set()
    for path, operaciones in app.openapi()["paths"].items():
        normalizado = re.sub(r"\{[^}]+\}", "{}", path)
        for metodo in operaciones:
            if metodo in {"get", "post", "put", "patch", "delete"}:
                rutas.add((metodo.upper(), normalizado))
    return rutas


def _rutas_frontend() -> set[tuple[str, str]]:
    texto = API_JS.read_text(encoding="utf-8")
    rutas = set()
    coincidencias = list(_CALL.finditer(texto))
    for indice, match in enumerate(coincidencias):
        path = match.group(2)
        if "${endpoint}" in path:
            continue  # se resuelve abajo con las llamadas a enviarArchivo
        siguiente = (
            coincidencias[indice + 1].start()
            if indice + 1 < len(coincidencias)
            else len(texto)
        )
        segmento = texto[match.end():siguiente]
        metodo = re.search(r"method:\s*'([A-Z]+)'", segmento)
        rutas.add((metodo.group(1) if metodo else "GET", _normalizar(path)))
    for match in _ARCHIVO.finditer(texto):
        rutas.add(("POST", _normalizar(match.group(1))))
    return rutas


def test_endpoints_de_api_js_existen_en_fastapi():
    backend = _rutas_backend()
    faltantes = sorted(_rutas_frontend() - backend)
    assert not faltantes, f"api.js llama rutas inexistentes en FastAPI: {faltantes}"


def test_api_js_no_referencia_endpoint_de_anulacion_incorrecto():
    texto = API_JS.read_text(encoding="utf-8")
    assert "/anular`" not in texto
    assert "/anulacion`" in texto
