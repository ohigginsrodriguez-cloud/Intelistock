from datetime import date
from enum import Enum

from pydantic import BaseModel, Field, model_validator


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


class DatosEntrenamiento(BaseModel):
    """Lo que recibe train.py: historico completo de un negocio"""

    negocio_id: str
    ventas: list[VentaHistorica]


class HorizontePrediccion(str, Enum):
    quince_dias = "15"
    treinta_dias = "30"


class UnidadHorizonte(str, Enum):
    calendario = "calendario"
    operativo = "operativo"


class SolicitudPrediccion(BaseModel):
    """Lo que recibe predict.py"""

    negocio_id: str
    producto_id: str
    horizonte_dias: HorizontePrediccion
    unidad_horizonte: UnidadHorizonte = UnidadHorizonte.calendario


class ResultadoPrediccion(BaseModel):
    """Lo que devuelve predict.py"""

    producto_id: str
    horizonte_dias: int
    unidad_horizonte: UnidadHorizonte = UnidadHorizonte.calendario
    cantidad_estimada: float
    # Obsoleto: refleja solo cantidad de historial; usar suficiencia_historial.
    confianza: str
    # fallback_suavizado | media_movil | ingenuo_estacional | random_forest | ninguno
    metodo_usado: str
    observaciones: int = 0
    # limitada | moderada | amplia | sin_datos. No es confianza estadística.
    suficiencia_historial: str = "sin_datos"
    # Error absoluto medio por día en el backtest del método (si hubo).
    error_promedio_diario: float | None = None
    wape: float | None = None
    horizonte_evaluado: int | None = None
