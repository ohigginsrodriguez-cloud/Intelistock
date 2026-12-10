"""Errores de dominio con código estable para la interfaz.

La respuesta conserva ``detail`` (texto en español, compatible con clientes
existentes) y agrega ``code`` para que la interfaz reaccione sin analizar
mensajes.
"""

from fastapi import Request
from fastapi.responses import JSONResponse


class ErrorDominio(Exception):
    def __init__(self, status: int, code: str, mensaje: str, extra: dict | None = None):
        super().__init__(mensaje)
        self.status = status
        self.code = code
        self.mensaje = mensaje
        self.extra = extra or {}


async def manejar_error_dominio(request: Request, exc: ErrorDominio) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status,
        content={"detail": exc.mensaje, "code": exc.code, **exc.extra},
    )
