from pydantic import BaseModel, ConfigDict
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
