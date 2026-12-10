# ADR 0006: Contratos tipados a mano y prueba de paridad

Estado: aceptada (2026-12-09).

**Contexto.** Se evaluó generar tipos desde OpenAPI.
**Decisión.** Tipos en `shared/api/types.ts` escritos a partir de los esquemas, más
una prueba backend que verifica que cada ruta llamada por la UI existe.
**Alternativas.** `openapi-typescript`: exige que todas las rutas declaren
`response_model` (varias devuelven diccionarios) y un paso de generación en CI.
**Consecuencias.** Riesgo de desalineación de campos (no de rutas); revisar al
completar `response_model` en todas las rutas para adoptar la generación.
