# ADR 0009: Selección de método de predicción por evidencia

Estado: aceptada (2026-12-09).

**Contexto.** Random Forest se usaba por defecto y la «confianza» era el número
de observaciones.
**Decisión.** Backtest multipaso (horizonte 15) contra media móvil e ingenuo
estacional; se publica el de menor MAE. La interfaz muestra «suficiencia de
historial» y el error medido, nunca intervalos ni confianza inventados.
**Alternativas.** Modelos adicionales (Croston, ETS): se pueden agregar como
candidatos al mismo backtest cuando haya datos que lo justifiquen.
**Consecuencias.** Más costo de entrenamiento por producto; resultados
explicables y comparables.
