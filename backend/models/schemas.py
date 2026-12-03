from pydantic import BaseModel, ConfigDict, Field, model_validator
from decimal import Decimal
from datetime import datetime
from typing import Optional


class ProductoCreate(BaseModel):
    negocio_id: int
    categoria_id: Optional[int] = None
    nombre: str
    precio_unitario: Decimal
    stock_actual: int = 0


class ProductoUpdate(BaseModel):
    nombre: Optional[str] = None
    precio_unitario: Optional[Decimal] = None
    stock_actual: Optional[int] = None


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
