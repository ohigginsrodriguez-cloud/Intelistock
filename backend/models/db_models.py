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
    negocio_id = Column(Integer, primary_key=True)
    nombre = Column(String(150), nullable=False)
    rfc = Column(String(20), unique=True)
    fecha_registro = Column(TIMESTAMP)
    estado = Column(String(20), nullable=False, default="activo")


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


class Membresia(Base):
    __tablename__ = "membresias"
    __table_args__ = (
        UniqueConstraint("usuario_id", "negocio_id", name="uq_membresia_usuario_negocio"),
        CheckConstraint(
            "rol IN ('usuario', 'administrador', 'superadministrador')",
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


class Categoria(Base):
    __tablename__ = "categorias"
    categoria_id = Column(Integer, primary_key=True)
    nombre = Column(String(100), nullable=False, unique=True)


class Producto(Base):
    __tablename__ = "productos"
    __table_args__ = (
        UniqueConstraint("negocio_id", "nombre", name="uq_productos_negocio_nombre"),
    )
    producto_id = Column(Integer, primary_key=True)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"))
    categoria_id = Column(Integer, ForeignKey("categorias.categoria_id"))
    nombre = Column(String(150), nullable=False)
    precio_unitario = Column(Numeric(10, 2), nullable=False)
    stock_actual = Column(Integer, nullable=False, default=0)


class Venta(Base):
    __tablename__ = "ventas"
    __table_args__ = (
        UniqueConstraint("negocio_id", "idempotency_key", name="uq_ventas_negocio_idempotencia"),
    )
    venta_id = Column(Integer, primary_key=True)
    negocio_id = Column(Integer, ForeignKey("negocios.negocio_id"))
    fecha_hora = Column(TIMESTAMP)
    total = Column(Numeric(12, 2))
    idempotency_key = Column(String(36))
    solicitud_sha256 = Column(String(64))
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


class InventarioMovimiento(Base):
    __tablename__ = "inventario_movimientos"
    movimiento_id = Column(Integer, primary_key=True)
    producto_id = Column(Integer, ForeignKey("productos.producto_id"))
    tipo_movimiento = Column(String(20), nullable=False)  # entrada | salida | ajuste
    cantidad = Column(Integer, nullable=False)
    fecha_hora = Column(TIMESTAMP)
    referencia_venta_id = Column(Integer, ForeignKey("ventas.venta_id"))
