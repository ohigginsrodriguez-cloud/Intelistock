import logging
import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from routers import auth, importacion, negocios, prediccion, productos
from routers import ventas
from database import db_is_available
from sqlalchemy.exc import OperationalError

logger = logging.getLogger(__name__)
app = FastAPI(title="IntelliStock API", version="1.0.0")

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
    allow_methods=["*"],
    allow_headers=["*"],
)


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
app.include_router(importacion.router)
app.include_router(prediccion.router)
app.include_router(ventas.router)
app.include_router(negocios.router)
app.include_router(auth.router)


@app.get("/")
def root():
    return {"status": "IntelliStock API funcionando"}


@app.get("/health")
def health():
    db_ok = db_is_available()
    if not db_ok:
        return JSONResponse(
            status_code=503,
            content={"status": "degraded", "database": "disconnected"},
        )
    return {"status": "ok", "database": "connected"}
