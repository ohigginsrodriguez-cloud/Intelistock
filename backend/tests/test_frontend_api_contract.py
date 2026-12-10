"""Paridad entre los endpoints que llama la UI y las rutas reales de FastAPI.

Lee los módulos ``api.ts`` de cada feature del frontend (y las llamadas
directas en páginas) buscando ``api(``, ``apiPage(``, ``apiRequest(`` y
``apiDownload(`` con su método HTTP.
"""

import re
from pathlib import Path

from main import app

FRONTEND_SRC = Path(__file__).resolve().parents[2] / "frontend" / "src"

_CALL = re.compile(
    r"\b(?:api|apiPage|apiRequest|apiDownload)(?:<[^>()]*(?:<[^>]*>)?[^>()]*>)?\(\s*`([^`]*)`|"
    r"\b(?:api|apiPage|apiRequest|apiDownload)(?:<[^>()]*(?:<[^>]*>)?[^>()]*>)?\(\s*'([^']*)'",
    re.DOTALL,
)
_UPLOAD = re.compile(r"upload\(\s*'([^']+)'")
_DYNAMIC = re.compile(r"\$\{[^}]*\}")


def _normalizar(path: str) -> str:
    path = path.split("?", 1)[0]
    # `${query({...})}` agrega la query string; se descarta completa.
    path = re.sub(r"\$\{query\(.*$", "", path, flags=re.DOTALL)
    path = _DYNAMIC.sub("{}", path)
    # Un placeholder pegado a texto literal (p. ej. `${query(...)}`) es una query.
    path = re.sub(r"(?<!/)\{\}", "", path)
    return path


def _rutas_backend() -> set[tuple[str, str]]:
    rutas = set()
    for path, operaciones in app.openapi()["paths"].items():
        normalizado = re.sub(r"\{[^}]+\}", "{}", path)
        for metodo in operaciones:
            if metodo in {"get", "post", "put", "patch", "delete"}:
                rutas.add((metodo.upper(), normalizado))
    return rutas


def _archivos() -> list[Path]:
    return [
        path for path in FRONTEND_SRC.rglob("*.ts*")
        if not path.name.endswith((".test.ts", ".test.tsx"))
        and "shared/api/client.ts" not in path.as_posix()
    ]


def _rutas_frontend() -> set[tuple[str, str]]:
    rutas = set()
    for archivo in _archivos():
        texto = archivo.read_text(encoding="utf-8")
        coincidencias = list(_CALL.finditer(texto))
        for indice, match in enumerate(coincidencias):
            path = match.group(1) or match.group(2)
            if not path.startswith("/"):
                continue
            siguiente = coincidencias[indice + 1].start() if indice + 1 < len(coincidencias) else len(texto)
            segmento = texto[match.end():siguiente]
            metodo = re.search(r"method:\s*'([A-Z]+)'", segmento[:400])
            rutas.add((metodo.group(1) if metodo else "GET", _normalizar(path)))
        for match in _UPLOAD.finditer(texto):
            rutas.add(("POST", _normalizar(match.group(1))))
    return rutas


def test_la_ui_solo_llama_rutas_existentes():
    frontend = _rutas_frontend()
    assert len(frontend) > 40, "El analizador no encontró las llamadas de la UI"
    faltantes = sorted(frontend - _rutas_backend())
    assert not faltantes, f"La UI llama rutas inexistentes en FastAPI: {faltantes}"


def test_la_ui_usa_el_endpoint_correcto_de_anulacion():
    texto = (FRONTEND_SRC / "features" / "sales" / "api.ts").read_text(encoding="utf-8")
    assert "/anular`" not in texto
    assert "/anulacion`" in texto
