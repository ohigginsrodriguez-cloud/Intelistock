import logging
import os
import re
from time import perf_counter
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

from core.errores import ErrorDominio, manejar_error_dominio
from database import db_is_available
from routers import (
    auth,
    calendario,
    importacion,
    inventario,
    negocios,
    plataforma,
    prediccion,
    productos,
    ventas,
)

logger = logging.getLogger(__name__)
REQUEST_ID_VALIDO = re.compile(r"[A-Za-z0-9-]{8,64}")
request_logger = logging.getLogger("uvicorn.error")
app = FastAPI(title="IntelliStock API", version="0.1.0")

allowed_hosts = [
    host.strip()
    for host in os.getenv("ALLOWED_HOSTS", "*").split(",")
    if host.strip()
]
app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173",
        ).split(",")
        if origin.strip()
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-CSRF-Token", "Idempotency-Key", "X-Request-ID"],
    expose_headers=["X-Total-Count", "X-Request-ID", "Content-Disposition"],
)


@app.middleware("http")
async def registrar_duracion(request: Request, call_next):
    inicio = perf_counter()
    status = 500
    # Identificador de correlación: se acepta uno seguro del proxy o se genera.
    entrante = request.headers.get("X-Request-ID", "")
    request_id = entrante if REQUEST_ID_VALIDO.fullmatch(entrante) else uuid4().hex
    try:
        response = await call_next(request)
        status = response.status_code
        response.headers["Server-Timing"] = f"api;dur={(perf_counter() - inicio) * 1000:.1f}"
        response.headers["X-Request-ID"] = request_id
        return response
    finally:
        ruta = request.scope.get("route")
        # No registrar URL real, query, cookies ni cuerpo: pueden contener datos del negocio.
        request_logger.info(
            "http request_id=%s method=%s route=%s status=%s duration_ms=%.1f",
            request_id,
            request.method,
            ruta.path if ruta else "unmatched",
            status,
            (perf_counter() - inicio) * 1000,
        )


app.add_exception_handler(ErrorDominio, manejar_error_dominio)


@app.exception_handler(OperationalError)
async def db_error_handler(request: Request, exc: OperationalError):
    return JSONResponse(
        status_code=503,
        content={
            "detail": "Base de datos no disponible. El backend funciona pero no puede acceder a PostgreSQL.",
            "db_status": "down",
        },
    )


@app.exception_handler(Exception)
async def general_error_handler(request: Request, exc: Exception):
    logger.exception("Error no controlado en %s", request.url.path, exc_info=exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "Ocurrió un error interno inesperado."},
    )


app.include_router(productos.router)
app.include_router(inventario.router)
app.include_router(inventario.router_negocio)
app.include_router(importacion.router)
app.include_router(prediccion.router)
app.include_router(ventas.router)
app.include_router(calendario.router)
app.include_router(negocios.router)
app.include_router(auth.router)
app.include_router(plataforma.router)


@app.get("/")
def root():
    return {"status": "IntelliStock API funcionando"}


@app.get("/live")
def liveness():
    return {"status": "alive"}


@app.get("/ready")
def readiness():
    db_ok = db_is_available()
    if not db_ok:
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "database": "disconnected"},
        )
    return {"status": "ready", "database": "connected"}


@app.get("/health")
def health():
    db_ok = db_is_available()
    if not db_ok:
        return JSONResponse(
            status_code=503,
            content={"status": "degraded", "database": "disconnected"},
        )
    return {"status": "ok", "database": "connected"}
