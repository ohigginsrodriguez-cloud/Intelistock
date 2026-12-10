import sys
from datetime import timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

import provision_business
import service.provisioning_service as provisioning_service
from core.clock import ahora_utc
from models.db_models import (
    Base,
    EventoAuditoria,
    Membresia,
    Negocio,
    Sesion,
    Usuario,
)
from service.auth_service import hash_password, verificar_password
from service.provisioning_service import (
    NombreNegocioInvalidoError,
    UsernameDuplicadoError,
    UsernameInvalidoError,
    provisionar_negocio,
)


@pytest.fixture
def provisioning_db():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        yield db
    engine.dispose()


def test_provisioning_creates_active_business_owner_membership_and_safe_audit(
    provisioning_db,
):
    secret = "owner-password-strong-123"

    negocio_id = provisionar_negocio(
        provisioning_db,
        "  Piloto Norte  ",
        "  Owner.Admin  ",
        secret,
    )

    negocio = provisioning_db.get(Negocio, negocio_id)
    usuario = provisioning_db.query(Usuario).one()
    membresia = provisioning_db.query(Membresia).one()
    evento = provisioning_db.query(EventoAuditoria).one()
    assert negocio.nombre == "Piloto Norte"
    assert negocio.estado == "activo"
    assert usuario.username == "owner.admin"
    assert usuario.activo is True
    assert usuario.password_hash != secret
    assert verificar_password(usuario, secret)
    assert membresia.usuario_id == usuario.usuario_id
    assert membresia.negocio_id == negocio_id
    assert membresia.rol == "administrador"
    # Un dueño aprovisionado no obtiene acceso global de plataforma (S1).
    assert usuario.es_admin_plataforma is False
    assert evento.usuario_id is None
    assert evento.negocio_id == negocio_id
    assert evento.accion == "provisionar_negocio"
    assert evento.recurso == "negocio"
    assert evento.detalle == {"rol": "administrador"}
    assert secret not in str(evento.detalle)
    assert usuario.password_hash not in str(evento.detalle)


@pytest.mark.parametrize(
    ("nombre", "username", "error"),
    [
        ("  ", "owner", NombreNegocioInvalidoError),
        ("N" * 151, "owner", NombreNegocioInvalidoError),
        ("Piloto", "ab", UsernameInvalidoError),
        ("Piloto", "owner @ invalid", UsernameInvalidoError),
    ],
)
def test_provisioning_rejects_invalid_nonsecret_inputs_without_records(
    provisioning_db, nombre, username, error
):
    with pytest.raises(error):
        provisionar_negocio(
            provisioning_db,
            nombre,
            username,
            "owner-password-strong-123",
        )

    assert provisioning_db.query(Negocio).count() == 0
    assert provisioning_db.query(Usuario).count() == 0
    assert provisioning_db.query(Membresia).count() == 0
    assert provisioning_db.query(EventoAuditoria).count() == 0


def test_provisioning_rejects_invalid_password_without_records(provisioning_db):
    with pytest.raises(ValueError, match="entre 12 y 1024"):
        provisionar_negocio(provisioning_db, "Piloto", "owner", "short")

    assert provisioning_db.query(Negocio).count() == 0
    assert provisioning_db.query(Usuario).count() == 0
    assert provisioning_db.query(Membresia).count() == 0
    assert provisioning_db.query(EventoAuditoria).count() == 0


def test_duplicate_username_does_not_associate_or_revoke_existing_account(
    provisioning_db,
):
    original_hash = hash_password("existing-password-123")
    usuario = Usuario(username="owner", password_hash=original_hash, activo=True)
    provisioning_db.add(usuario)
    provisioning_db.flush()
    sesion = Sesion(
        token_hash="a" * 64,
        usuario_id=usuario.usuario_id,
        csrf_token="csrf",
        expira=ahora_utc() + timedelta(hours=1),
    )
    provisioning_db.add(sesion)
    provisioning_db.commit()

    with pytest.raises(UsernameDuplicadoError):
        provisionar_negocio(
            provisioning_db,
            "Nuevo piloto",
            "OWNER",
            "replacement-password-456",
        )

    provisioning_db.expire_all()
    assert provisioning_db.query(Negocio).count() == 0
    assert provisioning_db.query(Membresia).count() == 0
    assert provisioning_db.query(EventoAuditoria).count() == 0
    assert provisioning_db.get(Usuario, usuario.usuario_id).password_hash == original_hash
    assert provisioning_db.get(Sesion, sesion.token_hash) is not None


def test_cli_reports_existing_username_without_exposing_password(
    monkeypatch, provisioning_db, capsys
):
    existing_hash = hash_password("existing-password-123")
    provisioning_db.add(
        Usuario(username="owner", password_hash=existing_hash, activo=True)
    )
    provisioning_db.commit()
    secret = "replacement-password-456"
    answers = iter([secret, secret])
    monkeypatch.setattr(provision_business, "SessionLocal", lambda: provisioning_db)
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "provision_business.py",
            "--nombre-negocio",
            "Piloto",
            "--username",
            "OWNER",
        ],
    )
    monkeypatch.setattr(provision_business.sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr(provision_business, "getpass", lambda prompt: next(answers))

    with pytest.raises(SystemExit):
        provision_business.main()

    output = capsys.readouterr()
    assert "no asocia cuentas existentes" in output.err
    assert secret not in output.out
    assert secret not in output.err
    assert provisioning_db.query(Negocio).count() == 0
    assert provisioning_db.query(Membresia).count() == 0
    assert provisioning_db.query(Usuario).one().password_hash == existing_hash


def test_provisioning_rolls_back_every_record_when_audit_fails(
    monkeypatch, provisioning_db
):
    def fail_audit(*args, **kwargs):
        raise RuntimeError("audit unavailable")

    monkeypatch.setattr(provisioning_service, "registrar_evento", fail_audit)

    with pytest.raises(RuntimeError, match="audit unavailable"):
        provisionar_negocio(
            provisioning_db,
            "Piloto",
            "owner",
            "owner-password-strong-123",
        )

    assert provisioning_db.query(Negocio).count() == 0
    assert provisioning_db.query(Usuario).count() == 0
    assert provisioning_db.query(Membresia).count() == 0
    assert provisioning_db.query(EventoAuditoria).count() == 0


def test_cli_is_interactive_and_does_not_expose_password(
    monkeypatch, provisioning_db, capsys
):
    secret = "owner-password-strong-123"
    answers = iter([secret, secret])
    monkeypatch.setattr(
        provision_business,
        "SessionLocal",
        lambda: provisioning_db,
    )
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "provision_business.py",
            "--nombre-negocio",
            "Piloto",
            "--username",
            "Owner",
        ],
    )
    monkeypatch.setattr(provision_business.sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr(provision_business, "getpass", lambda prompt: next(answers))

    provision_business.main()

    output = capsys.readouterr()
    assert secret not in output.out
    assert secret not in output.err
    assert provisioning_db.query(Negocio).count() == 1


def test_cli_requires_tty_and_database_url(monkeypatch, capsys):
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "provision_business.py",
            "--nombre-negocio",
            "Piloto",
            "--username",
            "owner",
        ],
    )
    monkeypatch.setattr(provision_business.sys.stdin, "isatty", lambda: False)
    with pytest.raises(SystemExit):
        provision_business.main()
    assert "terminal interactiva" in capsys.readouterr().err

    monkeypatch.setattr(provision_business.sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr(provision_business, "SessionLocal", None)
    with pytest.raises(SystemExit):
        provision_business.main()
    assert "DATABASE_URL" in capsys.readouterr().err


def test_cli_does_not_expose_database_error_details(
    monkeypatch, provisioning_db, capsys
):
    secret = "owner-password-strong-123"
    answers = iter([secret, secret])
    monkeypatch.setattr(provision_business, "SessionLocal", lambda: provisioning_db)
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "provision_business.py",
            "--nombre-negocio",
            "Piloto",
            "--username",
            "owner",
        ],
    )
    monkeypatch.setattr(provision_business.sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr(provision_business, "getpass", lambda prompt: next(answers))
    monkeypatch.setattr(
        provision_business,
        "provisionar_negocio",
        lambda *args: (_ for _ in ()).throw(
            SQLAlchemyError("sensitive SQL parameters")
        ),
    )

    with pytest.raises(SystemExit):
        provision_business.main()

    output = capsys.readouterr()
    assert "error de base de datos" in output.err
    assert "sensitive SQL parameters" not in output.err
    assert secret not in output.err
