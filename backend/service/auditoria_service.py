"""Registro mínimo de acciones relevantes, sin secretos ni datos de formularios."""

from core.clock import ahora_utc
from models.db_models import EventoAuditoria


def registrar_evento(
    db,
    *,
    usuario_id: int | None,
    accion: str,
    recurso: str,
    negocio_id: int | None = None,
    recurso_id: int | None = None,
    detalle: dict | None = None,
) -> EventoAuditoria:
    evento = EventoAuditoria(
        fecha_hora=ahora_utc(),
        usuario_id=usuario_id,
        negocio_id=negocio_id,
        accion=accion,
        recurso=recurso,
        recurso_id=recurso_id,
        detalle=detalle,
    )
    db.add(evento)
    return evento
