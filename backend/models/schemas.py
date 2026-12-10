import re
from datetime import date, datetime
from decimal import Decimal
from enum import Enum
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SKU_PATRON = re.compile(r"[A-Z0-9][A-Z0-9._/-]{0,63}")


def normalizar_sku(value: object) -> object:
    """SKU opcional: mayúsculas sin espacios exteriores; vacío equivale a nulo."""
    if value is None or not isinstance(value, str):
        return value
    value = value.strip().upper()
    if not value:
        return None
    if SKU_PATRON.fullmatch(value) is None:
        raise ValueError(
            "El SKU admite letras, números, punto, guion, guion bajo y diagonal (máx. 64)"
        )
    return value


class ProductoBase(BaseModel):
    model_config = ConfigDict(extra="forbid")
    negocio_id: int = Field(gt=0)
    categoria_id: Optional[int] = None
    nombre: str = Field(min_length=1, max_length=150)
    sku: Optional[str] = Field(default=None, max_length=64)
    precio_unitario: Decimal = Field(ge=0, max_digits=10, decimal_places=2)

    @field_validator("sku", mode="before")
    @classmethod
    def _normalizar_sku(cls, value: object) -> object:
        return normalizar_sku(value)

    @field_validator("nombre")
    @classmethod
    def nombre_no_vacio(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("El nombre del producto es obligatorio")
        return value


class ProductoCreate(ProductoBase):
    # El alta acepta un saldo inicial opcional y lo registra en el Kardex.
    stock_actual: int = Field(default=0, ge=0)


class ProductoUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: Optional[str] = Field(default=None, min_length=1, max_length=150)
    sku: Optional[str] = Field(default=None, max_length=64)

    @field_validator("sku", mode="before")
    @classmethod
    def _normalizar_sku(cls, value: object) -> object:
        return normalizar_sku(value)
    precio_unitario: Optional[Decimal] = Field(
        default=None, ge=0, max_digits=10, decimal_places=2
    )

    @field_validator("nombre")
    @classmethod
    def nombre_no_vacio(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("El nombre del producto es obligatorio")
        return value


class ProductoOut(ProductoBase):
    model_config = ConfigDict(from_attributes=True)
    producto_id: int
    stock_actual: int = Field(ge=0)
    activo: bool
    dado_baja_en: Optional[datetime] = None
    dado_baja_por: Optional[int] = None
    motivo_baja: Optional[str] = None


class NegocioOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    negocio_id: int
    nombre: str
    rfc: Optional[str] = None
    fecha_registro: Optional[datetime] = None
    estado: str
    estado_suscripcion: str = "activo"
    suscripcion_vence_el: Optional[date] = None


class NegocioUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: str = Field(min_length=1, max_length=150)

    @field_validator("nombre")
    @classmethod
    def nombre_no_vacio(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("El nombre del negocio es obligatorio")
        return value


class EstadoSuscripcion(str, Enum):
    ACTIVO = "activo"
    SUSPENDIDO = "suspendido"


class SuscripcionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    estado_suscripcion: Optional[EstadoSuscripcion] = None
    suscripcion_vence_el: Optional[date] = None

    @model_validator(mode="after")
    def al_menos_un_campo(self):
        if not self.model_fields_set:
            raise ValueError("Envía al menos un campo de suscripción")
        if (
            "estado_suscripcion" in self.model_fields_set
            and self.estado_suscripcion is None
        ):
            raise ValueError("estado_suscripcion no puede ser nulo")
        return self


class NegocioSuscripcionOut(BaseModel):
    negocio_id: int
    nombre: str
    estado: str
    estado_suscripcion: str
    suscripcion_vence_el: Optional[date] = None
    acceso_habilitado: bool
    total_productos: int
    total_usuarios: int
    total_ventas: int


class EstadoOperativo(str, Enum):
    ABIERTO = "abierto"
    CERRADO = "cerrado"
    HORARIO_REDUCIDO = "horario_reducido"
    SIN_DATO = "sin_dato"


class TipoVenta(str, Enum):
    ACTUAL = "actual"
    HISTORICA = "historica"


class EstadoVenta(str, Enum):
    VIGENTE = "vigente"
    ANULADA = "anulada"


class TipoOperacionAdministrativa(str, Enum):
    ENTRADA = "entrada"
    AJUSTE = "ajuste"
    ANULACION_VENTA = "anulacion_venta"
    BAJA_PRODUCTO = "baja_producto"


class TipoMovimientoInventario(str, Enum):
    ENTRADA = "entrada"
    SALIDA = "salida"
    AJUSTE = "ajuste"
    REVERSION_VENTA = "reversion_venta"


class CalendarioOperativoUpsert(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fecha: date
    estado: EstadoOperativo
    minutos_operativos: Optional[int] = Field(default=None, ge=0, le=1440)

    @model_validator(mode="after")
    def minutos_coherentes(self):
        if self.estado in (EstadoOperativo.CERRADO, EstadoOperativo.SIN_DATO) and (
            self.minutos_operativos
        ):
            raise ValueError("Un día cerrado o sin dato no puede tener minutos operativos")
        return self


class CalendarioOperativoOut(CalendarioOperativoUpsert):
    model_config = ConfigDict(from_attributes=True)


class DiaSemanaOperativo(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dia_semana: int = Field(ge=1, le=7)
    estado: EstadoOperativo


class CalendarioOperativoLote(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fecha_desde: date
    fecha_hasta: date
    dias: list[DiaSemanaOperativo] = Field(min_length=1, max_length=7)
    minutos_operativos: Optional[int] = Field(
        default=None, ge=0, le=1440
    )
    # Por defecto se conservan las fechas ya registradas (excepciones).
    sobrescribir_existentes: bool = False

    @model_validator(mode="after")
    def rango_y_dias_validos(self):
        if self.fecha_desde > self.fecha_hasta:
            raise ValueError("fecha_desde no puede ser posterior a fecha_hasta")
        if (self.fecha_hasta - self.fecha_desde).days > 365:
            raise ValueError(
                "El rango del calendario no puede exceder 366 días"
            )
        dias = [dia.dia_semana for dia in self.dias]
        if len(dias) != len(set(dias)):
            raise ValueError("No repitas días de la semana")
        return self


class EstadoHorario(str, Enum):
    ABIERTO = "abierto"
    CERRADO = "cerrado"
    HORARIO_REDUCIDO = "horario_reducido"


class HorarioDiaIn(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)
    dia_semana: int = Field(ge=1, le=7)
    estado: EstadoHorario
    minutos_operativos: Optional[int] = Field(default=None, ge=1, le=1440)

    @model_validator(mode="after")
    def cerrado_sin_minutos(self):
        if self.estado == EstadoHorario.CERRADO and self.minutos_operativos is not None:
            raise ValueError("Un día cerrado no tiene minutos operativos")
        return self


class HorarioSemanalIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    vigente_desde: date
    dias: list[HorarioDiaIn] = Field(min_length=7, max_length=7)

    @model_validator(mode="after")
    def siete_dias_distintos(self):
        if sorted(dia.dia_semana for dia in self.dias) != list(range(1, 8)):
            raise ValueError("Indica exactamente un estado para cada día de la semana")
        return self


class HorarioSemanalOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    horario_id: int
    vigente_desde: date
    creado_en: datetime
    dias: list[HorarioDiaIn]


class HorarioSemanalEstadoOut(BaseModel):
    vigente: Optional[HorarioSemanalOut] = None
    programados: list[HorarioSemanalOut]
    anteriores: list[HorarioSemanalOut]


class DiaEfectivoOut(BaseModel):
    fecha: date
    estado: str
    minutos_operativos: Optional[int] = None
    origen: str


class CoberturaHistoricaConfirmacion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fecha_desde: date
    fecha_hasta: date

    @model_validator(mode="after")
    def rango_valido(self):
        if self.fecha_desde > self.fecha_hasta:
            raise ValueError("fecha_desde no puede ser posterior a fecha_hasta")
        return self


class CoberturaHistoricaOut(CoberturaHistoricaConfirmacion):
    model_config = ConfigDict(from_attributes=True)
    cobertura_id: int
    estado: str
    confirmado_por: int
    confirmado_en: datetime


class LineaVentaCreate(BaseModel):
    producto_id: int = Field(gt=0)
    cantidad: int = Field(gt=0, le=100000)
    # Precio que vio quien registra; si cambió, la venta se rechaza con 409.
    precio_unitario_esperado: Optional[Decimal] = Field(
        default=None, ge=0, max_digits=10, decimal_places=2
    )


class VentaCreate(BaseModel):
    negocio_id: int = Field(gt=0)
    detalles: list[LineaVentaCreate] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def sin_productos_repetidos(self):
        ids = [linea.producto_id for linea in self.detalles]
        if len(ids) != len(set(ids)):
            raise ValueError("Cada producto debe aparecer una sola vez por venta")
        return self


class LineaVentaHistoricaCreate(BaseModel):
    producto_id: int = Field(gt=0)
    cantidad: int = Field(gt=0, le=100000)
    precio_unitario: Decimal = Field(ge=0, max_digits=10, decimal_places=2)


class VentaHistoricaCreate(BaseModel):
    negocio_id: int = Field(gt=0)
    fecha: date
    detalles: list[LineaVentaHistoricaCreate] = Field(min_length=1, max_length=100)

    @field_validator("fecha")
    @classmethod
    def fecha_no_futura(cls, value: date) -> date:
        if value > date.today():
            raise ValueError("La fecha histórica no puede estar en el futuro")
        return value

    @model_validator(mode="after")
    def sin_productos_repetidos(self):
        ids = [linea.producto_id for linea in self.detalles]
        if len(ids) != len(set(ids)):
            raise ValueError("Cada producto debe aparecer una sola vez por ticket")
        return self


class LineaVentaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    producto_id: int
    nombre_producto: Optional[str] = None
    sku: Optional[str] = None
    cantidad: int
    precio_unitario_venta: Decimal
    subtotal: Optional[Decimal] = None


class VentaResumenOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    venta_id: int
    negocio_id: int
    fecha_hora: Optional[datetime]
    total: Optional[Decimal]
    tipo_venta: TipoVenta
    estado: EstadoVenta
    anulada_en: Optional[datetime] = None
    anulada_por: Optional[int] = None
    motivo_anulacion: Optional[str] = None
    origen: Optional[str] = None
    fecha_local: Optional[date] = None
    registrada_por: Optional[int] = None
    registrada_por_nombre: Optional[str] = None
    anulada_por_nombre: Optional[str] = None
    importacion_id: Optional[int] = None
    lineas: Optional[int] = None
    unidades: Optional[int] = None


class VentaOut(VentaResumenOut):
    detalles: list[LineaVentaOut]


class OperacionAdministrativaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    operacion_id: int
    negocio_id: int
    tipo: TipoOperacionAdministrativa
    idempotency_key: str
    motivo: str
    usuario_id: int
    fecha_hora: datetime
    producto_id: Optional[int] = None
    venta_id: Optional[int] = None


class InventarioMovimientoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    movimiento_id: int
    producto_id: Optional[int] = None
    nombre_producto: Optional[str] = None
    variacion: Optional[int] = None
    motivo: Optional[str] = None
    usuario_id: Optional[int] = None
    usuario_nombre: Optional[str] = None
    tipo_movimiento: TipoMovimientoInventario
    cantidad: int
    fecha_hora: Optional[datetime] = None
    referencia_venta_id: Optional[int] = None
    operacion_id: Optional[int] = None
    saldo_anterior: Optional[int] = None
    saldo_resultante: Optional[int] = None


class EntradaInventarioCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    cantidad: int = Field(gt=0)
    motivo: str = Field(min_length=1, max_length=500)

    @field_validator("motivo", mode="before")
    @classmethod
    def normalizar_motivo(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        value = value.strip()
        if not value:
            raise ValueError("El motivo no puede estar vacío")
        return value


class AjusteInventarioCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    saldo_objetivo: int = Field(ge=0)
    motivo: str = Field(min_length=1, max_length=500)

    @field_validator("motivo", mode="before")
    @classmethod
    def normalizar_motivo(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        value = value.strip()
        if not value:
            raise ValueError("El motivo no puede estar vacío")
        return value


class OperacionInventarioOut(BaseModel):
    operacion_id: int
    movimiento_id: int
    producto_id: int
    saldo_anterior: int
    saldo_resultante: int
    tipo: TipoOperacionAdministrativa
    cantidad: int
    fecha_hora: datetime
    idempotency_key: str
    motivo: str


class MotivoAdministrativoCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    motivo: str = Field(min_length=1, max_length=500)

    @field_validator("motivo", mode="before")
    @classmethod
    def normalizar_motivo(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        value = value.strip()
        if not value:
            raise ValueError("El motivo no puede estar vacío")
        return value


class AnulacionVentaOut(BaseModel):
    operacion: OperacionAdministrativaOut
    venta: VentaResumenOut
    estado: EstadoVenta
    lineas_restauradas: list[InventarioMovimientoOut]


class BajaProductoOut(BaseModel):
    operacion: OperacionAdministrativaOut
    producto: ProductoOut


class InvitacionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre_negocio_sugerido: Optional[str] = Field(default=None, max_length=150)
    horas_vigencia: int = Field(default=48, ge=1, le=168)

    @field_validator("nombre_negocio_sugerido", mode="before")
    @classmethod
    def normalizar_sugerencia(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        value = value.strip()
        return value or None


class InvitacionActivacion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=16, max_length=256)
    nombre_negocio: str = Field(min_length=1, max_length=150)
    username: str = Field(min_length=3, max_length=80)
    password: str = Field(min_length=12, max_length=1024)

    @field_validator("nombre_negocio", mode="before")
    @classmethod
    def normalizar_nombre(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        value = value.strip()
        if not value:
            raise ValueError("El nombre del negocio es obligatorio")
        return value

    @field_validator("username", mode="before")
    @classmethod
    def normalizar_username(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        value = value.strip().lower()
        if re.fullmatch(r"[a-z0-9_.-]{3,80}", value) is None:
            raise ValueError(
                "Usa 3-80 letras, números, puntos, guiones o guiones bajos"
            )
        return value


class PasswordRecoveryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=1, max_length=80)


class PasswordRecoveryConfirm(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=16, max_length=256)
    nueva_password: str = Field(min_length=12, max_length=1024)


class PrediccionCatalogoItem(BaseModel):
    producto_id: int
    nombre: str
    stock_actual: int
    cantidad_estimada: float
    confianza: str
    metodo_usado: str
    estado: str
    motivo: Optional[str] = None
    observaciones: int = 0
    suficiencia_historial: str = "sin_datos"
    error_promedio_diario: Optional[float] = None


class PrediccionCatalogoOut(BaseModel):
    total: int
    omitidos: int
    limit: int
    resultados: list[PrediccionCatalogoItem]
