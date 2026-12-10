"""Vigencia de suscripciones: lista blanca de estado y zona horaria."""

from datetime import date, datetime, timezone

import pytest

from security import permissions


def test_solo_el_estado_activo_habilita_el_negocio():
    assert permissions.suscripcion_habilitada("activo", None) is True
    for estado in (None, "", "suspendido", "cancelado", "ACTIVO"):
        assert permissions.suscripcion_habilitada(estado, None) is False


def test_vigencia_compara_la_fecha_local_del_negocio(monkeypatch):
    class RelojFijo(datetime):
        @classmethod
        def now(cls, tz=None):
            # 02:00 UTC del 8 de diciembre = 20:00 del 7 de diciembre en CDMX.
            return datetime(2026, 12, 8, 2, 0, tzinfo=timezone.utc).astimezone(tz)

    monkeypatch.setattr(permissions, "datetime", RelojFijo)
    assert permissions.suscripcion_habilitada("activo", date(2026, 12, 7)) is True
    assert permissions.suscripcion_habilitada("activo", date(2026, 12, 6)) is False
    assert permissions.suscripcion_habilitada(
        "activo", date(2026, 12, 7), zona_horaria="UTC"
    ) is False


def test_vigencia_acepta_una_fecha_de_referencia_explicita():
    assert permissions.suscripcion_habilitada(
        "activo", date(2026, 12, 7), hoy=date(2026, 12, 7)
    ) is True
    assert permissions.suscripcion_habilitada(
        "activo", date(2026, 12, 6), hoy=date(2026, 12, 7)
    ) is False


@pytest.mark.parametrize("zona", ["Zona/Inexistente", ""])
def test_zona_invalida_cae_en_la_fecha_local_del_servidor(zona):
    assert permissions.suscripcion_habilitada(
        "activo", date(2099, 1, 1), zona_horaria=zona
    ) is True


def test_business_roles_never_include_platform_role():
    from security.permissions import Rol

    assert {rol.value for rol in Rol} == {"usuario", "administrador"}
