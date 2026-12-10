"""Consultas de la consola de plataforma.

Semántica de suscripción (una sola para negocio y plataforma):

- Acceso: ``activo`` | ``suspendido`` | ``vencido``. ``vencido`` significa
  ``estado_suscripcion = 'activo'`` con ``suscripcion_vence_el`` anterior a hoy
  (fecha local).
- Proximidad del vencimiento: ``sin_vencimiento`` | ``normal`` | ``por_vencer``
  | ``vencida``. ``por_vencer`` = vence dentro de ``DIAS_POR_VENCER`` días
  (configurable con ``PLATAFORMA_DIAS_POR_VENCER``; 15 por defecto). Un negocio
  suspendido conserva su proximidad, por eso las categorías no son excluyentes.

La consola no expone ventas, productos ni inventario de los negocios.
"""

import os
from datetime import date, timedelta

from sqlalchemy import case, func, or_
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from models.db_models import (
    EventoAuditoria,
    InvitacionRegistro,
    Membresia,
    Negocio,
    Producto,
    TrabajoEntrenamiento,
    Usuario,
    Venta,
)
from security.permissions import hoy_negocio, suscripcion_habilitada
from service.auditoria_service import registrar_evento


def _dias_por_vencer() -> int:
    try:
        return max(1, int(os.getenv("PLATAFORMA_DIAS_POR_VENCER", "15")))
    except ValueError:
        return 15


DIAS_POR_VENCER = _dias_por_vencer()
ACCIONES_PLATAFORMA = (
    "actualizar_suscripcion",
    "crear_invitacion_registro",
    "revocar_invitacion_registro",
    "activar_invitacion_registro",
    "provisionar_negocio",
    "conceder_admin_plataforma",
    "revocar_admin_plataforma",
    "consultar_negocio_plataforma",
    "restablecer_password_administrativo",
    "confirmar_admin_plataforma",
    "migracion_admin_plataforma",
    "migracion_admin_plataforma_excluido",
)


class NegocioNoEncontradoError(Exception):
    pass


class InvitacionNoEncontradaError(Exception):
    pass


class InvitacionNoRevocableError(Exception):
    pass


ACCIONES_RESOLUCION = (
    "confirmar_admin_plataforma", "conceder_admin_plataforma", "revocar_admin_plataforma",
)


def revisiones_pendientes(db: Session) -> list[dict]:
    """Decisiones de la migración de roles que nadie ha revisado todavía.

    Una decisión queda resuelta cuando, después de ella, existe un evento de
    confirmación, concesión o revocación para la misma cuenta.
    """
    decisiones = db.query(EventoAuditoria).filter(
        EventoAuditoria.accion.in_((
            "migracion_admin_plataforma", "migracion_admin_plataforma_excluido",
        ))
    ).all()
    pendientes = []
    for evento in decisiones:
        resuelta = db.query(EventoAuditoria.evento_id).filter(
            EventoAuditoria.recurso == "usuario",
            EventoAuditoria.recurso_id == evento.recurso_id,
            EventoAuditoria.accion.in_(ACCIONES_RESOLUCION),
            EventoAuditoria.evento_id > evento.evento_id,
        ).first()
        usuario = db.get(Usuario, evento.recurso_id)
        if resuelta or usuario is None:
            continue
        pendientes.append({
            "usuario_id": usuario.usuario_id,
            "username": usuario.username,
            "es_admin_plataforma": bool(usuario.es_admin_plataforma),
            "decision": (
                "concedido" if evento.accion == "migracion_admin_plataforma" else "excluido"
            ),
            "criterio": (evento.detalle or {}).get("criterio"),
        })
    return sorted(pendientes, key=lambda item: item["username"])


def estado_acceso(negocio: Negocio, hoy: date) -> str:
    if negocio.estado_suscripcion == "suspendido":
        return "suspendido"
    if not suscripcion_habilitada(
        negocio.estado_suscripcion, negocio.suscripcion_vence_el, hoy
    ):
        return "vencido"
    return "activo"


def proximidad_vencimiento(vence_el: date | None, hoy: date) -> str:
    if vence_el is None:
        return "sin_vencimiento"
    if vence_el < hoy:
        return "vencida"
    if vence_el <= hoy + timedelta(days=DIAS_POR_VENCER):
        return "por_vencer"
    return "normal"


def _conteos(db: Session, ids: list[int]) -> dict[str, dict[int, int]]:
    if not ids:
        return {"productos": {}, "integrantes": {}, "tickets": {}}

    def agrupar(consulta):
        return {negocio_id: int(total) for negocio_id, total in consulta.all()}

    return {
        "productos": agrupar(
            db.query(Producto.negocio_id, func.count(Producto.producto_id))
            .filter(Producto.negocio_id.in_(ids), Producto.activo.is_(True))
            .group_by(Producto.negocio_id)
        ),
        "integrantes": agrupar(
            db.query(Membresia.negocio_id, func.count(Membresia.membresia_id))
            .filter(Membresia.negocio_id.in_(ids))
            .group_by(Membresia.negocio_id)
        ),
        "tickets": agrupar(
            db.query(Venta.negocio_id, func.count(Venta.venta_id))
            .filter(
                Venta.negocio_id.in_(ids),
                Venta.estado == "vigente",
                Venta.origen == "caja",
            )
            .group_by(Venta.negocio_id)
        ),
    }


def negocio_dict(negocio: Negocio, hoy: date, conteos: dict | None = None) -> dict:
    conteos = conteos or {"productos": {}, "integrantes": {}, "tickets": {}}
    acceso = estado_acceso(negocio, hoy)
    return {
        "negocio_id": negocio.negocio_id,
        "nombre": negocio.nombre,
        "fecha_registro": negocio.fecha_registro,
        "estado_suscripcion": negocio.estado_suscripcion,
        "suscripcion_vence_el": negocio.suscripcion_vence_el,
        "estado_acceso": acceso,
        "acceso_habilitado": acceso == "activo",
        "proximidad_vencimiento": proximidad_vencimiento(negocio.suscripcion_vence_el, hoy),
        "dias_para_vencer": (
            (negocio.suscripcion_vence_el - hoy).days
            if negocio.suscripcion_vence_el else None
        ),
        "total_productos": conteos["productos"].get(negocio.negocio_id, 0),
        "total_integrantes": conteos["integrantes"].get(negocio.negocio_id, 0),
        "total_tickets": conteos["tickets"].get(negocio.negocio_id, 0),
    }


def resumen(db: Session) -> dict:
    hoy = hoy_negocio()
    negocios = db.query(Negocio).all()
    acceso = {"activo": 0, "suspendido": 0, "vencido": 0}
    proximidad = {"sin_vencimiento": 0, "normal": 0, "por_vencer": 0, "vencida": 0}
    for negocio in negocios:
        acceso[estado_acceso(negocio, hoy)] += 1
        proximidad[proximidad_vencimiento(negocio.suscripcion_vence_el, hoy)] += 1
    ahora = ahora_utc()
    invitaciones_pendientes = db.query(func.count(InvitacionRegistro.invitacion_id)).filter(
        InvitacionRegistro.usado_en.is_(None),
        InvitacionRegistro.revocada_en.is_(None),
        InvitacionRegistro.expira_en > ahora,
    ).scalar() or 0
    trabajos = dict(
        db.query(TrabajoEntrenamiento.estado, func.count(TrabajoEntrenamiento.trabajo_id))
        .filter(
            or_(
                TrabajoEntrenamiento.estado.in_(("pendiente", "ejecutando")),
                TrabajoEntrenamiento.solicitado_en >= ahora - timedelta(days=7),
            )
        )
        .group_by(TrabajoEntrenamiento.estado)
        .all()
    )
    return {
        "fecha": hoy,
        "dias_por_vencer": DIAS_POR_VENCER,
        "negocios": {"total": len(negocios), "acceso": acceso, "proximidad": proximidad},
        "invitaciones_pendientes": invitaciones_pendientes,
        "trabajos": {
            "en_curso": trabajos.get("pendiente", 0) + trabajos.get("ejecutando", 0),
            "fallidos_7_dias": trabajos.get("fallido", 0),
            "completados_7_dias": trabajos.get("completado", 0),
        },
        "usuarios_activos": db.query(func.count(Usuario.usuario_id)).filter(
            Usuario.activo.is_(True)
        ).scalar() or 0,
        "revisiones_admin_pendientes": revisiones_pendientes(db),
    }


def listar_negocios(
    db: Session,
    *,
    q: str | None = None,
    estado: str | None = None,
    limit: int = 25,
    offset: int = 0,
) -> tuple[list[dict], int]:
    hoy = hoy_negocio()
    consulta = db.query(Negocio)
    if q:
        consulta = consulta.filter(func.lower(Negocio.nombre).like(f"%{q.strip().lower()}%"))
    limite_por_vencer = hoy + timedelta(days=DIAS_POR_VENCER)
    if estado == "suspendido":
        consulta = consulta.filter(Negocio.estado_suscripcion == "suspendido")
    elif estado == "vencido":
        consulta = consulta.filter(
            Negocio.estado_suscripcion == "activo", Negocio.suscripcion_vence_el < hoy
        )
    elif estado == "activo":
        consulta = consulta.filter(
            Negocio.estado_suscripcion == "activo",
            or_(Negocio.suscripcion_vence_el.is_(None), Negocio.suscripcion_vence_el >= hoy),
        )
    elif estado == "por_vencer":
        consulta = consulta.filter(
            Negocio.suscripcion_vence_el >= hoy,
            Negocio.suscripcion_vence_el <= limite_por_vencer,
        )
    total = consulta.count()
    negocios = consulta.order_by(
        case((Negocio.suscripcion_vence_el.is_(None), 1), else_=0),
        Negocio.suscripcion_vence_el, Negocio.nombre,
    ).offset(offset).limit(limit).all()
    conteos = _conteos(db, [negocio.negocio_id for negocio in negocios])
    return [negocio_dict(negocio, hoy, conteos) for negocio in negocios], total


def detalle_negocio(db: Session, negocio_id: int, actor_id: int) -> dict:
    negocio = db.get(Negocio, negocio_id)
    if negocio is None:
        raise NegocioNoEncontradoError
    hoy = hoy_negocio()
    integrantes = [
        {"usuario_id": usuario_id, "username": username, "rol": rol, "activo": activo}
        for usuario_id, username, rol, activo in db.query(
            Usuario.usuario_id, Usuario.username, Membresia.rol, Usuario.activo
        ).join(Membresia, Membresia.usuario_id == Usuario.usuario_id)
        .filter(Membresia.negocio_id == negocio_id)
        .order_by(Membresia.rol, Usuario.username)
    ]
    eventos = (
        db.query(EventoAuditoria, Usuario.username)
        .outerjoin(Usuario, Usuario.usuario_id == EventoAuditoria.usuario_id)
        .filter(
            EventoAuditoria.negocio_id == negocio_id,
            EventoAuditoria.accion.in_(ACCIONES_PLATAFORMA + (
                "agregar_membresia", "retirar_membresia", "cambiar_rol", "crear_usuario",
            )),
        )
        .order_by(EventoAuditoria.evento_id.desc())
        .limit(20)
        .all()
    )
    invitacion = db.query(InvitacionRegistro).filter_by(negocio_creado_id=negocio_id).first()
    # El acceso administrativo al detalle queda registrado.
    registrar_evento(
        db, usuario_id=actor_id, negocio_id=negocio_id,
        accion="consultar_negocio_plataforma", recurso="negocio", recurso_id=negocio_id,
    )
    db.commit()
    return {
        **negocio_dict(negocio, hoy, _conteos(db, [negocio_id])),
        "integrantes": integrantes,
        "origen": "invitacion" if invitacion else "aprovisionamiento",
        "eventos": [_evento_dict(evento, username) for evento, username in eventos],
    }


def _evento_dict(evento: EventoAuditoria, username: str | None) -> dict:
    return {
        "evento_id": evento.evento_id,
        "fecha_hora": evento.fecha_hora,
        "accion": evento.accion,
        "recurso": evento.recurso,
        "recurso_id": evento.recurso_id,
        "negocio_id": evento.negocio_id,
        "usuario_id": evento.usuario_id,
        "usuario_nombre": username,
        "detalle": evento.detalle,
    }


def estado_invitacion(invitacion: InvitacionRegistro, ahora) -> str:
    if invitacion.revocada_en is not None:
        return "revocada"
    if invitacion.usado_en is not None:
        return "usada"
    if invitacion.expira_en <= ahora:
        return "expirada"
    return "pendiente"


def listar_invitaciones(
    db: Session, estado: str | None = None, limit: int = 50, offset: int = 0
) -> tuple[list[dict], int]:
    ahora = ahora_utc()
    consulta = db.query(InvitacionRegistro, Usuario.username, Negocio.nombre).outerjoin(
        Usuario, Usuario.usuario_id == InvitacionRegistro.creado_por
    ).outerjoin(Negocio, Negocio.negocio_id == InvitacionRegistro.negocio_creado_id)
    if estado == "pendiente":
        consulta = consulta.filter(
            InvitacionRegistro.usado_en.is_(None),
            InvitacionRegistro.revocada_en.is_(None),
            InvitacionRegistro.expira_en > ahora,
        )
    elif estado == "usada":
        consulta = consulta.filter(InvitacionRegistro.usado_en.is_not(None))
    elif estado == "revocada":
        consulta = consulta.filter(InvitacionRegistro.revocada_en.is_not(None))
    elif estado == "expirada":
        consulta = consulta.filter(
            InvitacionRegistro.usado_en.is_(None),
            InvitacionRegistro.revocada_en.is_(None),
            InvitacionRegistro.expira_en <= ahora,
        )
    total = consulta.count()
    filas = consulta.order_by(InvitacionRegistro.invitacion_id.desc()).offset(
        offset
    ).limit(limit).all()
    return [
        {
            # El token nunca se expone: solo existe su hash.
            "invitacion_id": invitacion.invitacion_id,
            "nombre_negocio_sugerido": invitacion.nombre_negocio_sugerido,
            "creado_en": invitacion.creado_en,
            "creado_por_nombre": creador,
            "expira_en": invitacion.expira_en,
            "usado_en": invitacion.usado_en,
            "revocada_en": invitacion.revocada_en,
            "negocio_creado_id": invitacion.negocio_creado_id,
            "negocio_creado_nombre": negocio,
            "estado": estado_invitacion(invitacion, ahora),
        }
        for invitacion, creador, negocio in filas
    ], total


def revocar_invitacion(db: Session, invitacion_id: int, actor_id: int) -> None:
    invitacion = db.query(InvitacionRegistro).filter_by(
        invitacion_id=invitacion_id
    ).with_for_update().one_or_none()
    if invitacion is None:
        raise InvitacionNoEncontradaError
    if estado_invitacion(invitacion, ahora_utc()) != "pendiente":
        raise InvitacionNoRevocableError
    invitacion.revocada_en = ahora_utc()
    invitacion.revocada_por = actor_id
    registrar_evento(
        db, usuario_id=actor_id, accion="revocar_invitacion_registro",
        recurso="invitacion_registro", recurso_id=invitacion_id,
    )
    db.commit()


def listar_trabajos(
    db: Session, estado: str | None = None, limit: int = 50, offset: int = 0
) -> tuple[list[dict], int]:
    consulta = db.query(TrabajoEntrenamiento, Negocio.nombre).join(
        Negocio, Negocio.negocio_id == TrabajoEntrenamiento.negocio_id
    )
    if estado:
        consulta = consulta.filter(TrabajoEntrenamiento.estado == estado)
    total = consulta.count()
    filas = consulta.order_by(TrabajoEntrenamiento.trabajo_id.desc()).offset(
        offset
    ).limit(limit).all()
    return [
        {
            "trabajo_id": trabajo.trabajo_id,
            "negocio_id": trabajo.negocio_id,
            "negocio_nombre": nombre,
            "estado": trabajo.estado,
            "solicitado_en": trabajo.solicitado_en,
            "iniciado_en": trabajo.iniciado_en,
            "terminado_en": trabajo.terminado_en,
            "ultimo_latido": trabajo.ultimo_latido,
            # El worker guarda mensajes acotados y seguros, sin trazas.
            "error": trabajo.error,
            "productos_entrenados": (
                len(trabajo.resultado.get("resumen_entrenamiento") or {})
                if isinstance(trabajo.resultado, dict) else None
            ),
        }
        for trabajo, nombre in filas
    ], total


def listar_auditoria(
    db: Session, accion: str | None = None, limit: int = 50, offset: int = 0
) -> tuple[list[dict], int]:
    consulta = db.query(EventoAuditoria, Usuario.username).outerjoin(
        Usuario, Usuario.usuario_id == EventoAuditoria.usuario_id
    ).filter(EventoAuditoria.accion.in_(ACCIONES_PLATAFORMA))
    if accion:
        consulta = consulta.filter(EventoAuditoria.accion == accion)
    total = consulta.count()
    filas = consulta.order_by(EventoAuditoria.evento_id.desc()).offset(offset).limit(limit).all()
    return [_evento_dict(evento, username) for evento, username in filas], total
