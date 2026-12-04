---
name: code-review
description: >-
  Revisa cambios de IntelliStock en busca de errores, regresiones, riesgos de
  autorización, datos y accesibilidad sin editarlos. Úsala para una segunda
  revisión independiente antes de integrar.
---

# Revisión de código

1. No modifiques archivos ni hagas commits.
2. Revisa el diff contra el objetivo y los contratos existentes.
3. Prioriza hallazgos por severidad: seguridad/datos, corrección, regresión,
   pruebas y mantenibilidad.
4. Para cada hallazgo, incluye archivo, línea aproximada, impacto y corrección
   propuesta. No inventes problemas sin evidencia.
5. Si no hay hallazgos, indícalo y lista riesgos residuales o pruebas faltantes.
