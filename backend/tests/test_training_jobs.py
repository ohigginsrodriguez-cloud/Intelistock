from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

import worker
from service import artefactos_service
from database import get_db
from main import app
from ml.src.schema import DatosEntrenamiento, VentaHistorica
from models.db_models import (
    Base,
    Membresia,
    ModeloArtefacto,
    Negocio,
    Producto,
    TrabajoEntrenamiento,
    Usuario,
)
from service.auth_service import hash_password
from service.entrenamiento_service import solicitar_entrenamiento


@pytest.fixture
def job_engine():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        db.add(Negocio(negocio_id=1, nombre="Local", estado="activo"))
        db.add(Usuario(usuario_id=1, username="admin",
                       password_hash=hash_password("password-strong-123")))
        db.flush()
        db.add(Membresia(usuario_id=1, negocio_id=1, rol="administrador"))
        db.add(
            Producto(
                producto_id=1,
                negocio_id=1,
                nombre="Producto",
                precio_unitario=10,
                stock_actual=0,
            )
        )
        db.commit()
    yield engine
    engine.dispose()


def test_enqueue_only_once_and_recover_failed_job(job_engine, monkeypatch):
    factory = lambda: Session(job_engine)
    with factory() as db:
        first = solicitar_entrenamiento(db, 1, 1).trabajo_id
        assert solicitar_entrenamiento(db, 1, 1).trabajo_id == first
        assert worker.tomar_siguiente(db) == first
        assert db.get(TrabajoEntrenamiento, first).estado == "ejecutando"

    with factory() as db:
        trabajo = db.get(TrabajoEntrenamiento, first)
        trabajo.iniciado_en = worker.ahora_utc() - timedelta(minutes=31)
        trabajo.ultimo_latido = trabajo.iniciado_en
        db.commit()
        worker.recuperar_interrumpidos(db)
        assert worker.tomar_siguiente(db) == first

    monkeypatch.setattr(
        worker, "construir_datos_entrenamiento",
        lambda negocio_id, db: DatosEntrenamiento(
            negocio_id=str(negocio_id), ventas=[]
        ),
    )
    worker.procesar(first, factory)
    with factory() as db:
        job = db.get(TrabajoEntrenamiento, first)
        assert job.estado == "fallido"
        assert "No hay ventas" in job.error
        assert solicitar_entrenamiento(db, 1, 1).trabajo_id != first


def test_recovery_keeps_a_recently_started_job(job_engine):
    factory = lambda: Session(job_engine)
    with factory() as db:
        job_id = solicitar_entrenamiento(db, 1, 1).trabajo_id
        assert worker.tomar_siguiente(db) == job_id
        worker.recuperar_interrumpidos(db)
        assert db.get(TrabajoEntrenamiento, job_id).estado == "ejecutando"


def test_worker_heartbeat_refreshes_its_lease(job_engine):
    factory = lambda: Session(job_engine)
    with factory() as db:
        job_id = solicitar_entrenamiento(db, 1, 1).trabajo_id
        assert worker.tomar_siguiente(db, "worker-a") == job_id
        before = db.get(TrabajoEntrenamiento, job_id).ultimo_latido
        worker._actualizar_latido(job_id, "worker-a", factory)
        db.expire_all()
        after = db.get(TrabajoEntrenamiento, job_id).ultimo_latido
        assert after >= before
        worker._actualizar_latido(job_id, "worker-b", factory)
        db.expire_all()
        assert db.get(TrabajoEntrenamiento, job_id).ultimo_latido == after


def test_worker_publishes_active_artifact_without_exposing_path(
    job_engine, monkeypatch, tmp_path
):
    factory = lambda: Session(job_engine)
    with factory() as db:
        job_id = solicitar_entrenamiento(db, 1, 1).trabajo_id
        worker.tomar_siguiente(db)

    inicio = date(2026, 1, 1)
    monkeypatch.setattr(worker, "construir_datos_entrenamiento", lambda negocio_id, db:
        DatosEntrenamiento(
            negocio_id=str(negocio_id),
            ventas=[
                VentaHistorica(
                    negocio_id=str(negocio_id), producto_id="1",
                    fecha=inicio + timedelta(days=n), cantidad_vendida=2,
                    estado_operativo="abierto",
                ) for n in range(30)
            ],
        )
    )
    monkeypatch.setattr(worker, "MODELS_DIR", tmp_path)
    monkeypatch.setattr(artefactos_service, "MODELS_DIR", tmp_path)

    def train(_datos, output_dir):
        output_dir.mkdir(parents=True)
        path = output_dir / "modelo.joblib"
        path.write_bytes(b"modelo")
        return {
            "1": {
                "metodo": "fallback_suavizado",
                "path": str(path),
            }
        }

    monkeypatch.setattr(worker, "entrenar_artefactos", train)
    worker.procesar(job_id, factory)
    with factory() as db:
        job = db.get(TrabajoEntrenamiento, job_id)
        assert job.estado == "completado"
        assert job.resultado["resumen_entrenamiento"]["1"] == {
            "metodo": "fallback_suavizado"
        }
        artifact = db.query(ModeloArtefacto).one()
        assert artifact.activo is True
        assert artifact.ruta_relativa.endswith("/modelo.joblib")


def test_worker_with_expired_lease_cannot_activate_artifacts(
    job_engine, monkeypatch, tmp_path
):
    factory = lambda: Session(job_engine)
    with factory() as db:
        job_id = solicitar_entrenamiento(db, 1, 1).trabajo_id
        worker.tomar_siguiente(db, "worker-a")

    monkeypatch.setattr(worker, "MODELS_DIR", tmp_path)
    monkeypatch.setattr(artefactos_service, "MODELS_DIR", tmp_path)
    inicio = date(2026, 1, 1)
    monkeypatch.setattr(
        worker,
        "construir_datos_entrenamiento",
        lambda negocio_id, db: DatosEntrenamiento(
            negocio_id=str(negocio_id),
            ventas=[
                VentaHistorica(
                    negocio_id=str(negocio_id),
                    producto_id="1",
                    fecha=inicio + timedelta(days=n),
                    cantidad_vendida=2,
                    estado_operativo="abierto",
                )
                for n in range(30)
            ],
        ),
    )

    def train(_datos, output_dir):
        with factory() as db:
            job = db.get(TrabajoEntrenamiento, job_id)
            job.lease_id = "worker-b"
            db.commit()
        output_dir.mkdir(parents=True)
        path = output_dir / "modelo.joblib"
        path.write_bytes(b"modelo")
        return {"1": {"metodo": "fallback_suavizado", "path": str(path)}}

    monkeypatch.setattr(worker, "entrenar_artefactos", train)
    worker.procesar(job_id, factory, worker_id="worker-a")

    with factory() as db:
        assert db.query(ModeloArtefacto).count() == 0
        job = db.get(TrabajoEntrenamiento, job_id)
        assert job.estado == "ejecutando"
        assert job.lease_id == "worker-b"


def test_worker_does_not_expose_unexpected_exception(job_engine, monkeypatch):
    factory = lambda: Session(job_engine)
    with factory() as db:
        job_id = solicitar_entrenamiento(db, 1, 1).trabajo_id
        worker.tomar_siguiente(db)

    def fail(negocio_id, db):
        raise ValueError("private-server-path")

    monkeypatch.setattr(worker, "construir_datos_entrenamiento", fail)
    worker.procesar(job_id, factory)
    with factory() as db:
        job = db.get(TrabajoEntrenamiento, job_id)
        assert job.estado == "fallido"
        assert "private-server-path" not in job.error


def test_http_enqueue_is_authorized_and_returns_202(job_engine):
    def scoped_db():
        with Session(job_engine) as db:
            yield db

    app.dependency_overrides[get_db] = scoped_db
    try:
        with TestClient(app) as client:
            assert client.post("/ml/entrenar?negocio_id=1").status_code == 401
            login = client.post("/auth/login", json={
                "username": "admin", "password": "password-strong-123"
            })
            token = login.json()["csrf_token"]
            headers = {"X-CSRF-Token": token}
            assert client.post("/ml/entrenar?negocio_id=1").status_code == 403
            assert client.post("/ml/entrenar?negocio_id=2", headers=headers).status_code == 404
            response = client.post("/ml/entrenar?negocio_id=1", headers=headers)
            assert response.status_code == 202
            job_id = response.json()["trabajo_id"]
            assert client.post("/ml/entrenar?negocio_id=1", headers=headers).json()["trabajo_id"] == job_id
            assert client.get(f"/ml/trabajos/{job_id}").json()["estado"] == "pendiente"
            assert client.get("/ml/trabajos?negocio_id=1").json()["trabajo_id"] == job_id
    finally:
        app.dependency_overrides.clear()
