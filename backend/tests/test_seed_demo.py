from datetime import datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

import seed_demo
from models.db_models import (
    Base,
    CalendarioOperativo,
    CoberturaHistorica,
    Membresia,
    Negocio,
    Usuario,
    Venta,
)
from security.permissions import hoy_negocio
from service.calendario_service import fechas_operativas


@pytest.fixture
def demo_db(monkeypatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        db.add_all([
            Negocio(negocio_id=1, nombre="Demo"),
            Usuario(usuario_id=1, username="admin", password_hash="hash"),
            Membresia(
                usuario_id=1,
                negocio_id=1,
                rol="administrador",
            ),
        ])
        db.commit()
    monkeypatch.setattr(seed_demo, "SessionLocal", lambda: Session(engine))
    return engine


def test_seed_demo_creates_calendar_and_coverage_for_empty_business(demo_db):
    seed_demo.seed(1)

    with Session(demo_db) as db:
        hoy = hoy_negocio()
        # Historial hasta ayer (el día en curso no está completo); el futuro
        # lo resuelve el horario semanal, sin materializar fechas.
        assert db.query(CalendarioOperativo).count() == seed_demo.DIAS_HISTORIAL
        assert db.query(CalendarioOperativo).filter_by(fecha=hoy).first() is None
        abiertos_futuros = fechas_operativas(
            db, 1, hoy + timedelta(days=1), hoy + timedelta(days=30)
        )
        assert len(abiertos_futuros) >= 15
        cobertura = db.query(CoberturaHistorica).one()
        assert cobertura.estado == "confirmada"
        assert cobertura.confirmado_por == 1
        assert cobertura.fecha_hasta < hoy
        assert db.query(Venta).count() > 0


def test_seed_demo_refuses_business_with_sales(demo_db):
    with Session(demo_db) as db:
        db.add(
            Venta(
                negocio_id=1,
                fecha_hora=datetime(2026, 1, 1, 12),
                total=0,
            )
        )
        db.commit()

    with pytest.raises(RuntimeError, match="solo se ejecuta sobre un negocio vacío"):
        seed_demo.seed(1)
