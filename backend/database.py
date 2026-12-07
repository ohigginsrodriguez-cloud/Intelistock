import logging
import os

from dotenv import load_dotenv
from fastapi import HTTPException
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import sessionmaker

load_dotenv()

logger = logging.getLogger(__name__)


def _resolver_database_url() -> str | URL | None:
    url = os.getenv("DATABASE_URL")
    if url:
        return url
    host = os.getenv("POSTGRES_HOST")
    user = os.getenv("POSTGRES_USER")
    password = os.getenv("POSTGRES_PASSWORD")
    db_name = os.getenv("POSTGRES_DB")
    if host and user and password and db_name:
        return URL.create(
            "postgresql+psycopg",
            username=user,
            password=password,
            host=host,
            port=int(os.getenv("POSTGRES_PORT", "5432")),
            database=db_name,
        )
    return None


DATABASE_URL = _resolver_database_url()

if DATABASE_URL:
    engine = create_engine(DATABASE_URL, pool_pre_ping=True)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
else:
    engine = None
    SessionLocal = None
    logger.warning("DATABASE_URL no configurada; los endpoints de datos no estarán disponibles")


def db_is_available():
    if SessionLocal is None:
        return False
    try:
        db = SessionLocal()
        try:
            db.execute(text("SELECT 1"))
            return True
        finally:
            db.close()
    except Exception:
        logger.exception("Falló la comprobación de disponibilidad de PostgreSQL")
        return False


def get_db():
    if SessionLocal is None:
        raise HTTPException(503, "Base de datos no disponible. DATABASE_URL no configurada.")
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
