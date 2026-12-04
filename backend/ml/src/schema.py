from pydantic import BaseModel, Field, model_validator
from datetime import date
from enum import Enum


class TipoMovimiento(str, Enum):
    entrada = "entrada"
    salida = "salida"


class EstadoOperativo(str, Enum):
    abierto = "abierto"
    cerrado = "cerrado"
    horario_reducido = "horario_reducido"
    sin_dato = "sin_dato"


class VentaHistorica(BaseModel):
    negocio_id: str
    producto_id: str
    fecha: date
    cantidad_vendida: int = Field(ge=0)  # ge = greater or equal to 0
    estado_operativo: EstadoOperativo = EstadoOperativo.sin_dato
    minutos_operativos: int | None = Field(default=None, ge=0)
    negocio_abierto: bool | None = Field(default=None, exclude=True)

    @model_validator(mode="before")
    @classmethod
    def no_mezclar_estado_y_contrato_legacy(cls, values):
        if not isinstance(values, dict):
            return values
        if "estado_operativo" in values and "negocio_abierto" in values:
            raise ValueError(
                "Use estado_operativo o negocio_abierto, pero no ambos"
            )
        if "negocio_abierto" in values and values["negocio_abierto"] is None:
            raise ValueError("negocio_abierto debe ser booleano")
        return values

    @model_validator(mode="after")
    def mapear_contrato_legacy(self):
        if "negocio_abierto" in self.model_fields_set:
            self.estado_operativo = (
                EstadoOperativo.abierto
                if self.negocio_abierto
                else EstadoOperativo.cerrado
            )
        return self


class MovimientoStock(BaseModel):
    negocio_id: str
    producto_id: str
    fecha: date
    tipo: TipoMovimiento
    cantidad: int = Field(gt=0)  # gt = greater than


class DatosEntrenamiento(BaseModel):
    """Lo que recibe train.py: historico completo de un negocio"""

    negocio_id: str
    ventas: list[VentaHistorica]
    movimientos_stock: list[MovimientoStock]


class HorizontePrediccion(str, Enum):
    quince_dias = "15"
    treinta_dias = "30"


class SolicitudPrediccion(BaseModel):
    """Lo que recibe predict.py"""

    negocio_id: str
    producto_id: str
    horizonte_dias: HorizontePrediccion


class ResultadoPrediccion(BaseModel):
    """Lo que devuelve predict.py"""

    producto_id: str
    horizonte_dias: int
    cantidad_estimada: float
    confianza: str  # "alta", "media", "baja"
    metodo_usado: str  # "random_forest" o "fallback_suavizado"
