from datetime import date, datetime
from decimal import Decimal
from enum import Enum
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ProductoCreate(BaseModel):
    negocio_id: int = Field(gt=0)
    categoria_id: Optional[int] = None
    nombre: str = Field(min_length=1, max_length=150)
    precio_unitario: Decimal = Field(ge=0, max_digits=10, decimal_places=2)
    stock_actual: int = Field(default=0, ge=0)

    @field_validator("nombre")
    @classmethod
    def nombre_no_vacio(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("El nombre del producto es obligatorio")
        return value


class ProductoUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: Optional[str] = Field(default=None, min_length=1, max_length=150)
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


class ProductoOut(ProductoCreate):
    model_config = ConfigDict(from_attributes=True)
    producto_id: int


class NegocioOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    negocio_id: int
    nombre: str
    rfc: Optional[str] = None
    fecha_registro: Optional[datetime] = None
    estado: str


class EstadoOperativo(str, Enum):
    ABIERTO = "abierto"
    CERRADO = "cerrado"
    HORARIO_REDUCIDO = "horario_reducido"
    SIN_DATO = "sin_dato"


class CalendarioOperativoUpsert(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fecha: date
    estado: EstadoOperativo
    minutos_operativos: Optional[int] = Field(default=None, ge=0)


class CalendarioOperativoOut(CalendarioOperativoUpsert):
    model_config = ConfigDict(from_attributes=True)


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
    cantidad: int = Field(gt=0)


class VentaCreate(BaseModel):
    negocio_id: int = Field(gt=0)
    detalles: list[LineaVentaCreate] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def sin_productos_repetidos(self):
        ids = [linea.producto_id for linea in self.detalles]
        if len(ids) != len(set(ids)):
            raise ValueError("Cada producto debe aparecer una sola vez por venta")
        return self


class LineaVentaHistoricaCreate(LineaVentaCreate):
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


class LineaVentaOut(LineaVentaCreate):
    model_config = ConfigDict(from_attributes=True)
    precio_unitario_venta: Decimal


class VentaResumenOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    venta_id: int
    negocio_id: int
    fecha_hora: Optional[datetime]
    total: Optional[Decimal]


class VentaOut(VentaResumenOut):
    detalles: list[LineaVentaOut]
