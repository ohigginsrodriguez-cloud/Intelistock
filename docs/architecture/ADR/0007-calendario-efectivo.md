# ADR 0007: Calendario efectivo con horario versionado

Estado: aceptada (2026-12-09).

**Contexto.** El horario se aplicaba fecha por fecha y el lote sobrescribía
excepciones; fechas sin registro bloqueaban predicciones.
**Decisión.** Horario semanal con vigencia (solo desde hoy) + excepciones por
fecha; precedencia excepción > horario > sin configurar; un único resolvedor
compartido por calendario, calidad de datos, tablero y ML.
**Alternativas.** Inferir horario del historial (podría reescribir la verdad);
seguir materializando fechas.
**Consecuencias.** El pasado no cambia al cambiar el horario; las fechas
materializadas antes quedan como excepciones (hay una acción para simplificar
las futuras idénticas).
