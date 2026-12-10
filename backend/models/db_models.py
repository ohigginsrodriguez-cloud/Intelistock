from sqlalchemy import (
    JSON,
    TIMESTAMP,
    Boolean,
    CheckConstraint,
    Column,
    Date,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import declarative_base, relationship

Base = declarative_base()


class Negocio(Base):
    __tablename__ = "negocios"
    __table_args__ = (
        CheckConstraint(
            "estado_suscripcion IN ('activo', 'suspendido')",
            name="ck_negocios_estado_suscripcion",
        ),
    )
    negocio_id = Column(Integer, primary_key=True)
    nombre = Column(String(150), nullable=False)
    rfc = Column(String(20), unique=True)
    fecha_registro = Column(TIMESTAMP)
    estado = Column(String(20), nullable=False, default="activo")
    estado_suscripcion = Column(
        String(20), nullable=False, default="activo", server_default="activo"
    )
    suscripcion_vence_el = Column(Date)


class CalendarioOperativo(Base):
    __tablename__ = "calendario_operativo"
    __table_args__ = (
        UniqueConstraint("negocio_id", "fecha", name="uq_calendario_operativo_negocio_fecha"),
        CheckConstraint(
            "estado IN ('abierto', 'cerrado', 'horario_reducido', 'sin_dato')",
            name="ck_calendario_operativo_estado",
        ),
        CheckConstraint(
            "minutos_operativos IS NULL OR minutos_operativos >= 0",
            name="ck_calendario_operativo_minutos",
        ),
    )
    calendario_operativo_id = Column(Integer, primary_key=True)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"), nullable=False)
    fecha = Column(Date, nullable=False)
    estado = Column(String(20), nullable=False)
    minutos_operativos = Column(Integer)


class HorarioSemanalVersion(Base):
    """Horario habitual vigente desde una fecha; las versiones no se reescriben.

    La fecha efectiva de un día se resuelve así: excepción explícita en
    ``calendario_operativo`` > versión vigente más reciente > sin configurar.
    """

    __tablename__ = "horarios_semanales"
    __table_args__ = (
        UniqueConstraint(
            "negocio_id", "vigente_desde", name="uq_horarios_semanales_vigencia"
        ),
    )
    horario_id = Column(Integer, primary_key=True)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"), nullable=False)
    vigente_desde = Column(Date, nullable=False)
    creado_por = Column(Integer, ForeignKey("usuarios.usuario_id"), nullable=False)
    creado_en = Column(TIMESTAMP, nullable=False)
    dias = relationship(
        "HorarioSemanalDia", order_by="HorarioSemanalDia.dia_semana",
        cascade="all, delete-orphan",
    )


class HorarioSemanalDia(Base):
    __tablename__ = "horarios_semanales_dias"
    __table_args__ = (
        CheckConstraint("dia_semana BETWEEN 1 AND 7", name="ck_horario_dia_semana"),
        CheckConstraint(
            "estado IN ('abierto', 'cerrado', 'horario_reducido')",
            name="ck_horario_dia_estado",
        ),
        CheckConstraint(
            "(estado = 'cerrado' AND minutos_operativos IS NULL) OR "
            "(estado <> 'cerrado' AND (minutos_operativos IS NULL OR "
            "minutos_operativos BETWEEN 1 AND 1440))",
            name="ck_horario_dia_minutos",
        ),
    )
    horario_id = Column(
        Integer, ForeignKey("horarios_semanales.horario_id", ondelete="CASCADE"),
        primary_key=True,
    )
    dia_semana = Column(Integer, primary_key=True)  # ISO: 1 = lunes
    estado = Column(String(20), nullable=False)
    minutos_operativos = Column(Integer)


class CoberturaHistorica(Base):
    __tablename__ = "coberturas_historicas"
    __table_args__ = (
        CheckConstraint(
            "fecha_desde <= fecha_hasta",
            name="ck_coberturas_historicas_rango",
        ),
    )
    cobertura_id = Column(Integer, primary_key=True)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"), nullable=False)
    fecha_desde = Column(Date, nullable=False)
    fecha_hasta = Column(Date, nullable=False)
    estado = Column(String(20), nullable=False)
    confirmado_por = Column(Integer, ForeignKey("usuarios.usuario_id"), nullable=False)
    confirmado_en = Column(TIMESTAMP, nullable=False)


class Usuario(Base):
    __tablename__ = "usuarios"
    usuario_id = Column(Integer, primary_key=True)
    username = Column(String(80), nullable=False, unique=True)
    password_hash = Column(String(255), nullable=False)
    activo = Column(Boolean, nullable=False, default=True)
    # Privilegio global de plataforma, independiente de cualquier membresía.
    es_admin_plataforma = Column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )


class Membresia(Base):
    __tablename__ = "membresias"
    __table_args__ = (
        UniqueConstraint("usuario_id", "negocio_id", name="uq_membresia_usuario_negocio"),
        CheckConstraint(
            "rol IN ('usuario', 'administrador')",
            name="ck_membresias_rol",
        ),
    )
    membresia_id = Column(Integer, primary_key=True)
    usuario_id = Column(Integer, ForeignKey("usuarios.usuario_id"), nullable=False)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"), nullable=False)
    rol = Column(String(20), nullable=False)


class Sesion(Base):
    __tablename__ = "sesiones"
    token_hash = Column(String(64), primary_key=True)
    usuario_id = Column(Integer, ForeignKey("usuarios.usuario_id"), nullable=False)
    csrf_token = Column(String(64), nullable=False)
    expira = Column(TIMESTAMP, nullable=False)
    creada_en = Column(TIMESTAMP)


class EventoAuditoria(Base):
    __tablename__ = "eventos_auditoria"
    evento_id = Column(Integer, primary_key=True)
    fecha_hora = Column(TIMESTAMP, nullable=False)
    usuario_id = Column(Integer, ForeignKey("usuarios.usuario_id"))
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"))
    accion = Column(String(80), nullable=False)
    recurso = Column(String(50), nullable=False)
    recurso_id = Column(Integer)
    detalle = Column(JSON)


class IntentosLogin(Base):
    __tablename__ = "intentos_login"
    usuario_id = Column(Integer, ForeignKey("usuarios.usuario_id", ondelete="CASCADE"), primary_key=True)
    fallos = Column(Integer, nullable=False)
    inicio_ventana = Column(TIMESTAMP, nullable=False)
    bloqueado_hasta = Column(TIMESTAMP)


class TrabajoEntrenamiento(Base):
    __tablename__ = "trabajos_entrenamiento"
    __table_args__ = (
        CheckConstraint(
            "estado IN ('pendiente', 'ejecutando', 'completado', 'fallido')",
            name="ck_trabajos_entrenamiento_estado",
        ),
        Index(
            "uq_trabajos_entrenamiento_activo", "negocio_id", unique=True,
            postgresql_where=text("estado IN ('pendiente', 'ejecutando')"),
            sqlite_where=text("estado IN ('pendiente', 'ejecutando')"),
        ),
    )
    trabajo_id = Column(Integer, primary_key=True)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"), nullable=False)
    solicitado_por = Column(Integer, ForeignKey("usuarios.usuario_id"), nullable=False)
    estado = Column(String(20), nullable=False)
    solicitado_en = Column(TIMESTAMP, nullable=False)
    iniciado_en = Column(TIMESTAMP)
    ultimo_latido = Column(TIMESTAMP)
    lease_id = Column(String(64))
    terminado_en = Column(TIMESTAMP)
    resultado = Column(JSON)
    error = Column(String(500))


class ModeloArtefacto(Base):
    __tablename__ = "modelos_artefactos"
    __table_args__ = (
        UniqueConstraint(
            "trabajo_id", "producto_id",
            name="uq_modelos_artefactos_trabajo_producto",
        ),
        Index(
            "uq_modelos_artefactos_activo",
            "negocio_id", "producto_id", unique=True,
            postgresql_where=text("activo"),
            sqlite_where=text("activo = 1"),
        ),
    )
    artefacto_id = Column(Integer, primary_key=True)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"), nullable=False)
    producto_id = Column(Integer, ForeignKey("productos.producto_id"), nullable=False)
    trabajo_id = Column(
        Integer, ForeignKey("trabajos_entrenamiento.trabajo_id"), nullable=False
    )
    ruta_relativa = Column(String(500), nullable=False)
    contrato_version = Column(String(80), nullable=False)
    creado_en = Column(TIMESTAMP, nullable=False)
    activo = Column(Boolean, nullable=False, default=False)


class InvitacionRegistro(Base):
    __tablename__ = "invitaciones_registro"
    # El esquema actual usa TIMESTAMP sin zona; se escribe siempre en UTC.
    invitacion_id = Column(Integer, primary_key=True)
    token_hash = Column(String(64), nullable=False, unique=True, index=True)
    nombre_negocio_sugerido = Column(String(150))
    creado_por = Column(
        Integer, ForeignKey("usuarios.usuario_id"), nullable=False
    )
    expira_en = Column(TIMESTAMP, nullable=False)
    usado_en = Column(TIMESTAMP)
    negocio_creado_id = Column(Integer, ForeignKey("negocios.negocio_id"))
    creado_en = Column(TIMESTAMP, nullable=False)
    revocada_en = Column(TIMESTAMP)
    revocada_por = Column(Integer, ForeignKey("usuarios.usuario_id"))


class TokenRecuperacion(Base):
    __tablename__ = "tokens_recuperacion"
    token_hash = Column(String(64), primary_key=True)
    usuario_id = Column(
        Integer, ForeignKey("usuarios.usuario_id", ondelete="CASCADE"), nullable=False
    )
    expira = Column(TIMESTAMP, nullable=False)
    usado_en = Column(TIMESTAMP)
    creado_en = Column(TIMESTAMP, nullable=False)


class Categoria(Base):
    __tablename__ = "categorias"
    categoria_id = Column(Integer, primary_key=True)
    nombre = Column(String(100), nullable=False, unique=True)


class Producto(Base):
    __tablename__ = "productos"
    __table_args__ = (
        UniqueConstraint("negocio_id", "nombre", name="uq_productos_negocio_nombre"),
        Index(
            "uq_productos_negocio_sku", "negocio_id", "sku", unique=True,
            postgresql_where=text("sku IS NOT NULL"),
            sqlite_where=text("sku IS NOT NULL"),
        ),
        CheckConstraint("stock_actual >= 0", name="ck_productos_stock_no_negativo"),
        CheckConstraint(
            "("
            "activo AND dado_baja_en IS NULL AND dado_baja_por IS NULL "
            "AND motivo_baja IS NULL"
            ") OR ("
            "NOT activo AND dado_baja_en IS NOT NULL AND dado_baja_por IS NOT NULL "
            "AND motivo_baja IS NOT NULL AND length(trim(motivo_baja)) > 0"
            ")",
            name="ck_productos_estado_baja",
        ),
    )
    producto_id = Column(Integer, primary_key=True)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"))
    categoria_id = Column(Integer, ForeignKey("categorias.categoria_id"))
    nombre = Column(String(150), nullable=False)
    # Identificador comercial opcional, único por negocio; nunca se fabrica.
    sku = Column(String(64))
    precio_unitario = Column(Numeric(10, 2), nullable=False)
    stock_actual = Column(Integer, nullable=False, default=0)
    activo = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    dado_baja_en = Column(TIMESTAMP)
    dado_baja_por = Column(Integer, ForeignKey("usuarios.usuario_id"))
    motivo_baja = Column(String(500))


def _origen_por_defecto(context) -> str:
    """Sin origen explícito no se afirma que una venta sea un ticket real."""
    tipo = context.get_current_parameters().get("tipo_venta") if context else None
    return "importacion" if tipo == "historica" else "legado"


class Venta(Base):
    __tablename__ = "ventas"
    __table_args__ = (
        UniqueConstraint("negocio_id", "idempotency_key", name="uq_ventas_negocio_idempotencia"),
        CheckConstraint(
            "tipo_venta IN ('actual', 'historica')",
            name="ck_ventas_tipo_venta",
        ),
        CheckConstraint(
            "estado IN ('vigente', 'anulada')",
            name="ck_ventas_estado",
        ),
        CheckConstraint(
            "("
            "estado = 'vigente' AND anulada_en IS NULL AND anulada_por IS NULL "
            "AND motivo_anulacion IS NULL"
            ") OR ("
            "estado = 'anulada' AND tipo_venta = 'actual' "
            "AND anulada_en IS NOT NULL "
            "AND anulada_por IS NOT NULL AND motivo_anulacion IS NOT NULL "
            "AND length(trim(motivo_anulacion)) > 0"
            ")",
            name="ck_ventas_estado_anulacion",
        ),
        CheckConstraint(
            "(tipo_venta = 'actual' AND origen IN ('caja', 'legado')) OR "
            "(tipo_venta = 'historica' AND origen IN ('captura_manual', 'importacion'))",
            name="ck_ventas_origen",
        ),
        Index("ix_ventas_negocio_fecha", "negocio_id", "fecha_hora"),
    )
    venta_id = Column(Integer, primary_key=True)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"))
    fecha_hora = Column(TIMESTAMP)
    total = Column(Numeric(12, 2))
    idempotency_key = Column(String(36))
    solicitud_sha256 = Column(String(64))
    tipo_venta = Column(
        String(20), nullable=False, default="actual", server_default="actual"
    )
    estado = Column(
        String(20), nullable=False, default="vigente", server_default="vigente"
    )
    anulada_en = Column(TIMESTAMP)
    anulada_por = Column(Integer, ForeignKey("usuarios.usuario_id"))
    motivo_anulacion = Column(String(500))
    # caja | legado | captura_manual | importacion (ver migración 20261209_20).
    origen = Column(
        String(20), nullable=False, default=_origen_por_defecto, server_default="legado"
    )
    registrada_por = Column(Integer, ForeignKey("usuarios.usuario_id"))
    importacion_id = Column(Integer, ForeignKey("importaciones_ventas.importacion_id"))
    detalles = relationship(
        "VentaDetalle", back_populates="venta",
        order_by="VentaDetalle.venta_detalle_id",
    )


class VentaDetalle(Base):
    __tablename__ = "venta_detalle"
    venta_detalle_id = Column(Integer, primary_key=True)
    venta_id = Column(Integer, ForeignKey("ventas.venta_id"))
    producto_id = Column(Integer, ForeignKey("productos.producto_id"))
    cantidad = Column(Integer, nullable=False)
    precio_unitario_venta = Column(Numeric(10, 2), nullable=False)
    venta = relationship("Venta", back_populates="detalles")


class OperacionAdministrativa(Base):
    __tablename__ = "operaciones_administrativas"
    __table_args__ = (
        UniqueConstraint(
            "negocio_id",
            "idempotency_key",
            name="uq_operaciones_administrativas_negocio_clave",
        ),
        CheckConstraint(
            "tipo IN ('entrada', 'ajuste', 'anulacion_venta', 'baja_producto')",
            name="ck_operaciones_administrativas_tipo",
        ),
        CheckConstraint(
            "length(idempotency_key) = 36",
            name="ck_operaciones_administrativas_clave",
        ),
        CheckConstraint(
            "length(solicitud_sha256) = 64",
            name="ck_operaciones_administrativas_hash",
        ),
        CheckConstraint(
            "length(trim(motivo)) > 0",
            name="ck_operaciones_administrativas_motivo",
        ),
        CheckConstraint(
            "("
            "tipo = 'anulacion_venta' AND venta_id IS NOT NULL "
            "AND producto_id IS NULL"
            ") OR ("
            "tipo IN ('entrada', 'ajuste', 'baja_producto') "
            "AND producto_id IS NOT NULL AND venta_id IS NULL"
            ")",
            name="ck_operaciones_administrativas_referencia",
        ),
    )
    operacion_id = Column(Integer, primary_key=True)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"), nullable=False)
    tipo = Column(String(30), nullable=False)
    idempotency_key = Column(String(36), nullable=False)
    solicitud_sha256 = Column(String(64), nullable=False)
    motivo = Column(String(500), nullable=False)
    usuario_id = Column(Integer, ForeignKey("usuarios.usuario_id"), nullable=False)
    fecha_hora = Column(TIMESTAMP, nullable=False)
    producto_id = Column(Integer, ForeignKey("productos.producto_id"))
    venta_id = Column(Integer, ForeignKey("ventas.venta_id"))


class ImportacionVentas(Base):
    __tablename__ = "importaciones_ventas"
    __table_args__ = (
        UniqueConstraint("negocio_id", "archivo_sha256", name="uq_importaciones_ventas_archivo"),
    )

    importacion_id = Column(Integer, primary_key=True)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"), nullable=False)
    archivo_sha256 = Column(String(64), nullable=False)
    filas_procesadas = Column(Integer, nullable=False)
    filas_insertadas = Column(Integer, nullable=False)
    filas_omitidas = Column(Integer, nullable=False)
    nombre_archivo = Column(String(255))
    importada_por = Column(Integer, ForeignKey("usuarios.usuario_id"))
    importada_en = Column(TIMESTAMP)


class InventarioMovimiento(Base):
    __tablename__ = "inventario_movimientos"
    __table_args__ = (
        CheckConstraint(
            "tipo_movimiento IN ('entrada', 'salida', 'ajuste', 'reversion_venta')",
            name="ck_inventario_movimientos_tipo",
        ),
        CheckConstraint(
            "cantidad > 0",
            name="ck_inventario_movimientos_cantidad_positiva",
        ),
        CheckConstraint(
            "("
            "saldo_anterior IS NULL AND saldo_resultante IS NULL"
            ") OR ("
            "saldo_anterior IS NOT NULL AND saldo_resultante IS NOT NULL "
            "AND saldo_anterior >= 0 AND saldo_resultante >= 0"
            ")",
            name="ck_inventario_movimientos_saldos",
        ),
    )
    movimiento_id = Column(Integer, primary_key=True)
    producto_id = Column(Integer, ForeignKey("productos.producto_id"))
    # entrada | salida | ajuste | reversion_venta
    tipo_movimiento = Column(String(20), nullable=False)
    cantidad = Column(Integer, nullable=False)
    fecha_hora = Column(TIMESTAMP)
    referencia_venta_id = Column(Integer, ForeignKey("ventas.venta_id"))
    operacion_id = Column(
        Integer, ForeignKey("operaciones_administrativas.operacion_id")
    )
    saldo_anterior = Column(Integer)
    saldo_resultante = Column(Integer)
