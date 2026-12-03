"""Reloj común para marcas temporales UTC del esquema actual."""

from datetime import datetime, timezone


def ahora_utc() -> datetime:
    # PostgreSQL usa TIMESTAMP sin zona en este esquema; escribir siempre UTC.
    return datetime.now(timezone.utc).replace(tzinfo=None)
