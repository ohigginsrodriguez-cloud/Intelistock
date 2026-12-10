import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

import manage_platform_admins as cli
from models.db_models import Base, EventoAuditoria, Usuario


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        session.add_all([
            Usuario(usuario_id=1, username="root", password_hash="x", es_admin_plataforma=True),
            Usuario(usuario_id=2, username="owner", password_hash="x"),
        ])
        session.commit()
        yield session
    engine.dispose()


def test_grant_and_revoke_are_audited(db):
    assert cli.listar(db) == ["root"]
    assert cli.cambiar(db, "OWNER", True) is True
    assert cli.listar(db) == ["owner", "root"]
    assert cli.cambiar(db, "owner", True) is False
    assert cli.cambiar(db, "owner", False) is True
    acciones = [evento.accion for evento in db.query(EventoAuditoria).all()]
    assert acciones == ["conceder_admin_plataforma", "revocar_admin_plataforma"]


def test_cannot_revoke_last_platform_admin(db):
    with pytest.raises(cli.UltimoAdministradorError):
        cli.cambiar(db, "root", False)
    with pytest.raises(cli.CuentaNoEncontradaError):
        cli.cambiar(db, "nadie", True)


def test_review_lista_decisiones_de_migracion_hasta_confirmarlas(db):
    from service.auditoria_service import registrar_evento
    from service.plataforma_service import revisiones_pendientes

    registrar_evento(db, usuario_id=None, accion="migracion_admin_plataforma",
                     recurso="usuario", recurso_id=1, detalle={"criterio": "excluye_aprovisionados"})
    registrar_evento(db, usuario_id=None, accion="migracion_admin_plataforma_excluido",
                     recurso="usuario", recurso_id=2, detalle={"criterio": "excluye_aprovisionados"})
    db.commit()
    pendientes = revisiones_pendientes(db)
    assert [(p["username"], p["decision"], p["es_admin_plataforma"]) for p in pendientes] == [
        ("owner", "excluido", False), ("root", "concedido", True),
    ]
    cli.confirmar(db, "root")
    assert [p["username"] for p in revisiones_pendientes(db)] == ["owner"]
    cli.cambiar(db, "owner", True)
    assert revisiones_pendientes(db) == []
