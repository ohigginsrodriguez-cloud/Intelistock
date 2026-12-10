"""Sesiones del navegador y alta de integrantes autorizada por negocio."""

import os

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import desc
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from database import get_db
from models.db_models import EventoAuditoria, Membresia, Usuario
from models.schemas import (
    InvitacionActivacion,
    InvitacionCreate,
    PasswordRecoveryConfirm,
    PasswordRecoveryRequest,
)
from security.dependencies import (
    COOKIE_NAME,
    Identidad,
    exigir_admin_plataforma,
    exigir_permiso,
    identidad_actual,
    identidad_con_csrf,
)
from security.permissions import Permiso, Rol
from service.auditoria_service import registrar_evento
from service.auth_service import (
    SESSION_HOURS,
    AccesoTemporalmenteBloqueado,
    PasswordActualIncorrecta,
    TokenRecuperacionInvalidoError,
    cambiar_password,
    confirmar_recuperacion_password,
    datos_sesion,
    hash_password,
    iniciar_sesion,
    resumen_sesiones,
    revocar_otras_sesiones,
    solicitar_recuperacion_password,
)
from service.invitaciones_service import (
    HorasVigenciaInvalidaError,
    InvitacionExpiradaError,
    InvitacionNoEncontradaError,
    InvitacionRevocadaError,
    InvitacionUsadaError,
    activar_invitacion,
    consultar_invitacion,
    crear_invitacion,
)
from service.provisioning_service import (
    NombreNegocioInvalidoError,
    UsernameDuplicadoError,
    UsernameInvalidoError,
)

router = APIRouter(tags=["autenticacion"])


class Credenciales(BaseModel):
    username: str = Field(max_length=80)
    password: str = Field(max_length=1024)


class AltaUsuario(BaseModel):
    username: str = Field(min_length=3, max_length=80, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: str = Field(min_length=12, max_length=1024)
    rol: Rol


class CambioPassword(BaseModel):
    current_password: str = Field(max_length=1024)
    new_password: str = Field(min_length=12, max_length=1024)
    new_password_confirmation: str = Field(min_length=12, max_length=1024)

    @model_validator(mode="after")
    def passwords_nuevas_coinciden(self):
        if self.new_password != self.new_password_confirmation:
            raise ValueError("La confirmación de la contraseña no coincide")
        return self


class CambioRol(BaseModel):
    rol: Rol


class AltaMembresia(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    rol: Rol


def _same_origin(request: Request):
    origin = request.headers.get("origin")
    if origin:
        permitidos = {
            value.strip() for value in os.getenv(
                "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
            ).split(",")
        }
        permitidos.add(f"{request.url.scheme}://{request.headers.get('host')}")
        if origin not in permitidos:
            raise HTTPException(403, "Origen no permitido")


def _no_cache(response: Response):
    response.headers["Cache-Control"] = "no-store"


def _establecer_cookie_sesion(response: Response, token: str):
    response.set_cookie(
        COOKIE_NAME, token, httponly=True, secure=os.getenv("COOKIE_SECURE") == "1",
        samesite="strict", max_age=SESSION_HOURS * 3600, path="/",
    )


@router.post("/auth/invitaciones", status_code=201)
def crear_invitacion_registro(
    datos: InvitacionCreate,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    """Genera un token de un solo uso; el texto claro solo se devuelve aquí."""
    exigir_admin_plataforma(
        identidad, "Solo la administración de la plataforma gestiona invitaciones"
    )
    try:
        registro, token = crear_invitacion(
            db,
            creador_id=identidad.usuario.usuario_id,
            nombre_negocio_sugerido=datos.nombre_negocio_sugerido,
            horas_vigencia=datos.horas_vigencia,
        )
    except (HorasVigenciaInvalidaError, NombreNegocioInvalidoError) as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"token": token, "expira_en": registro.expira_en}


@router.get("/auth/invitaciones/{token}")
def consultar_invitacion_registro(token: str, db: Session = Depends(get_db)):
    """Valida un token público sin revelar otros datos ni consumirlo."""
    try:
        registro = consultar_invitacion(db, token)
    except InvitacionNoEncontradaError as exc:
        raise HTTPException(404, "Invitación no encontrada") from exc
    except InvitacionUsadaError as exc:
        raise HTTPException(410, "La invitación ya fue utilizada") from exc
    except InvitacionExpiradaError as exc:
        raise HTTPException(410, "La invitación expiró") from exc
    except InvitacionRevocadaError as exc:
        raise HTTPException(410, "La invitación fue revocada") from exc
    return {
        "valida": True,
        "nombre_negocio_sugerido": registro.nombre_negocio_sugerido,
        "expira_en": registro.expira_en,
    }


@router.post("/auth/invitaciones/activar")
def activar_invitacion_registro(
    datos: InvitacionActivacion,
    response: Response,
    db: Session = Depends(get_db),
):
    """Consume la invitación, crea negocio/administrador y abre la sesión."""
    try:
        token_sesion, sesion, usuario = activar_invitacion(
            db,
            token=datos.token,
            nombre_negocio=datos.nombre_negocio,
            username=datos.username,
            password=datos.password,
        )
    except InvitacionNoEncontradaError as exc:
        raise HTTPException(404, "Invitación no encontrada") from exc
    except InvitacionUsadaError as exc:
        raise HTTPException(410, "La invitación ya fue utilizada") from exc
    except InvitacionExpiradaError as exc:
        raise HTTPException(410, "La invitación expiró") from exc
    except InvitacionRevocadaError as exc:
        raise HTTPException(410, "La invitación fue revocada") from exc
    except UsernameDuplicadoError as exc:
        raise HTTPException(409, "El nombre de usuario ya está registrado") from exc
    except (UsernameInvalidoError, NombreNegocioInvalidoError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc
    _establecer_cookie_sesion(response, token_sesion)
    _no_cache(response)
    return datos_sesion(db, usuario, sesion)


@router.post("/auth/login")
def login(
    datos: Credenciales, request: Request, response: Response,
    db: Session = Depends(get_db),
):
    _same_origin(request)
    try:
        resultado = iniciar_sesion(db, datos.username, datos.password)
    except AccesoTemporalmenteBloqueado:
        raise HTTPException(429, "Demasiados intentos. Inténtalo más tarde")
    if resultado is None:
        raise HTTPException(401, "Usuario o contraseña incorrectos")
    token, sesion, usuario = resultado
    _establecer_cookie_sesion(response, token)
    _no_cache(response)
    return datos_sesion(db, usuario, sesion)


@router.get("/auth/session")
def sesion_actual(
    response: Response, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    _no_cache(response)
    return datos_sesion(db, identidad.usuario, identidad.sesion)


@router.post("/auth/logout")
def logout(
    response: Response, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    registrar_evento(
        db, usuario_id=identidad.usuario.usuario_id, accion="cierre_sesion",
        recurso="sesion",
    )
    db.delete(identidad.sesion)
    db.commit()
    response.delete_cookie(COOKIE_NAME, path="/")
    _no_cache(response)
    return {"mensaje": "Sesión cerrada"}


@router.get("/auth/sesiones")
def sesiones_propias(
    response: Response,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    """Resumen sin tokens: cuántas sesiones abiertas tiene la cuenta."""
    _no_cache(response)
    return resumen_sesiones(db, identidad.usuario.usuario_id, identidad.sesion)


@router.post("/auth/sesiones/cerrar-otras")
def cerrar_otras_sesiones(
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    cerradas = revocar_otras_sesiones(
        db, identidad.usuario.usuario_id, identidad.sesion
    )
    return {"sesiones_cerradas": cerradas}


@router.post("/auth/change-password")
def cambiar_password_propia(
    datos: CambioPassword,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    try:
        cambiar_password(
            db,
            identidad.usuario.usuario_id,
            identidad.sesion,
            datos.current_password,
            datos.new_password,
        )
    except PasswordActualIncorrecta:
        db.rollback()
        raise HTTPException(400, "La contraseña actual es incorrecta")
    return {"mensaje": "Contraseña actualizada"}


def _exigir_gestion_integrantes(db: Session, identidad: Identidad, negocio_id: int) -> None:
    exigir_permiso(db, identidad, negocio_id, Permiso.GESTIONAR_USUARIOS)


def _administradores_restantes(db: Session, negocio_id: int, excluir_usuario_id: int) -> int:
    """Cuenta administradores bloqueando sus filas para serializar cambios."""
    filas = db.query(Membresia.membresia_id).filter(
        Membresia.negocio_id == negocio_id,
        Membresia.rol == Rol.ADMINISTRADOR.value,
        Membresia.usuario_id != excluir_usuario_id,
    ).with_for_update().all()
    return len(filas)


@router.get("/negocios/{negocio_id}/usuarios")
def listar_usuarios(
    negocio_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    _exigir_gestion_integrantes(db, identidad, negocio_id)
    filas = db.query(Usuario, Membresia.rol).join(Membresia).filter(
        Membresia.negocio_id == negocio_id
    ).order_by(Usuario.username).all()
    return [
        {"usuario_id": usuario.usuario_id, "username": usuario.username, "rol": rol}
        for usuario, rol in filas
    ]


@router.get("/negocios/{negocio_id}/auditoria")
def listar_auditoria(
    negocio_id: int,
    limit: int = Query(100, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    _exigir_gestion_integrantes(db, identidad, negocio_id)
    eventos = db.query(EventoAuditoria).filter(
        EventoAuditoria.negocio_id == negocio_id
    ).order_by(desc(EventoAuditoria.evento_id)).offset(offset).limit(limit).all()
    return [
        {
            "evento_id": evento.evento_id,
            "fecha_hora": evento.fecha_hora,
            "usuario_id": evento.usuario_id,
            "accion": evento.accion,
            "recurso": evento.recurso,
            "recurso_id": evento.recurso_id,
            "detalle": evento.detalle,
        }
        for evento in eventos
    ]


@router.post("/negocios/{negocio_id}/usuarios", status_code=201)
def crear_usuario(
    negocio_id: int, datos: AltaUsuario, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    _exigir_gestion_integrantes(db, identidad, negocio_id)
    usuario = Usuario(
        username=datos.username.lower(), password_hash=hash_password(datos.password),
    )
    try:
        db.add(usuario)
        db.flush()
        db.add(Membresia(
            usuario_id=usuario.usuario_id, negocio_id=negocio_id, rol=datos.rol.value,
        ))
        registrar_evento(
            db, usuario_id=identidad.usuario.usuario_id,
            negocio_id=negocio_id, accion="crear_usuario",
            recurso="usuario", recurso_id=usuario.usuario_id,
            detalle={"rol": datos.rol.value},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "El nombre de usuario ya está registrado")
    return {"usuario_id": usuario.usuario_id, "username": usuario.username, "rol": datos.rol}


@router.post("/negocios/{negocio_id}/membresias", status_code=201)
def agregar_integrante(
    negocio_id: int, datos: AltaMembresia, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    """Asocia una cuenta existente; nunca crea acceso a otros negocios."""
    _exigir_gestion_integrantes(db, identidad, negocio_id)
    usuario = db.query(Usuario).filter_by(username=datos.username.strip().lower()).first()
    if usuario is None or not usuario.activo:
        raise HTTPException(404, "Cuenta no encontrada")
    membresia = Membresia(
        usuario_id=usuario.usuario_id, negocio_id=negocio_id, rol=datos.rol.value
    )
    try:
        db.add(membresia)
        registrar_evento(
            db, usuario_id=identidad.usuario.usuario_id,
            negocio_id=negocio_id, accion="agregar_membresia",
            recurso="membresia", recurso_id=usuario.usuario_id,
            detalle={"rol": datos.rol.value},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "La cuenta ya pertenece a este negocio")
    return {"usuario_id": usuario.usuario_id, "rol": datos.rol}


@router.patch("/negocios/{negocio_id}/usuarios/{usuario_id}")
def cambiar_rol(
    negocio_id: int, usuario_id: int, datos: CambioRol,
    db: Session = Depends(get_db), identidad: Identidad = Depends(identidad_con_csrf),
):
    _exigir_gestion_integrantes(db, identidad, negocio_id)
    membresia = db.query(Membresia).filter_by(
        usuario_id=usuario_id, negocio_id=negocio_id
    ).with_for_update().first()
    if not membresia:
        raise HTTPException(404, "Usuario no encontrado en este negocio")
    if usuario_id == identidad.usuario.usuario_id:
        raise HTTPException(409, "No puedes cambiar tu propio perfil")
    if (
        membresia.rol == Rol.ADMINISTRADOR.value
        and datos.rol != Rol.ADMINISTRADOR
        and _administradores_restantes(db, negocio_id, usuario_id) == 0
    ):
        raise HTTPException(409, "El negocio debe conservar al menos un administrador")
    rol_anterior = membresia.rol
    membresia.rol = datos.rol.value
    registrar_evento(
        db, usuario_id=identidad.usuario.usuario_id,
        negocio_id=negocio_id, accion="cambiar_rol",
        recurso="membresia", recurso_id=usuario_id,
        detalle={"rol_anterior": rol_anterior, "rol_nuevo": datos.rol.value},
    )
    db.commit()
    return {"usuario_id": usuario_id, "rol": datos.rol}


@router.delete("/negocios/{negocio_id}/usuarios/{usuario_id}")
def quitar_integrante(
    negocio_id: int, usuario_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    _exigir_gestion_integrantes(db, identidad, negocio_id)
    membresia = db.query(Membresia).filter_by(
        usuario_id=usuario_id, negocio_id=negocio_id
    ).with_for_update().first()
    if membresia is None:
        raise HTTPException(404, "Usuario no encontrado en este negocio")
    if usuario_id == identidad.usuario.usuario_id:
        raise HTTPException(409, "No puedes retirar tu propia membresía")
    if (
        membresia.rol == Rol.ADMINISTRADOR.value
        and _administradores_restantes(db, negocio_id, usuario_id) == 0
    ):
        raise HTTPException(409, "El negocio debe conservar al menos un administrador")
    registrar_evento(
        db, usuario_id=identidad.usuario.usuario_id,
        negocio_id=negocio_id, accion="retirar_membresia",
        recurso="membresia", recurso_id=usuario_id,
        detalle={"rol": membresia.rol},
    )
    db.delete(membresia)
    db.commit()
    return {"mensaje": "Membresía retirada"}


@router.post("/auth/password-recovery/request")
def solicitar_recuperacion(
    datos: PasswordRecoveryRequest,
    db: Session = Depends(get_db),
):
    """Genera token de recuperación sin revelar si la cuenta existe."""
    solicitar_recuperacion_password(db, datos.username)
    return {
        "mensaje": "Si la cuenta existe y está activa, se generó una solicitud de recuperación."
    }


@router.post("/auth/password-recovery/confirm")
def confirmar_recuperacion(
    datos: PasswordRecoveryConfirm,
    db: Session = Depends(get_db),
):
    try:
        confirmar_recuperacion_password(db, datos.token, datos.nueva_password)
    except TokenRecuperacionInvalidoError as exc:
        raise HTTPException(400, "Token inválido o expirado") from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"mensaje": "Contraseña actualizada"}
