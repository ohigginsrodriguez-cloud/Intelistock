# ADR 0008: Tickets reales frente a agregados diarios

Estado: aceptada (2026-12-09).

**Contexto.** Los totales diarios importados se contaban como tickets.
**Decisión.** `ventas.origen` (`caja`, `legado`, `captura_manual`,
`importacion`); métricas de tickets solo con `caja`; ingresos con todo lo vigente.
**Alternativas.** Tabla separada para agregados (duplica consultas y la
predicción, que necesita ambos).
**Consecuencias.** Registros anteriores sin clave quedan como `legado` y no
inflan el número de tickets.
