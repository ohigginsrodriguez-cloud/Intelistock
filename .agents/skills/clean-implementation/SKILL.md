---
name: clean-implementation
description: >-
  Implementa cambios pequeños, mantenibles y consistentes con IntelliStock.
  Úsala al editar frontend o backend. No usar para explorar el repositorio ni
  para revisar un diff sin modificarlo.
---

# Implementación limpia

1. Lee el código vecino y reutiliza patrones, helpers y contratos existentes.
2. Haz el cambio mínimo que cumpla el objetivo; evita refactors, renombres
   masivos y formateos no relacionados.
3. Mantén responsabilidades separadas: rutas validan HTTP y permisos; servicios
   contienen reglas transaccionales; componentes no duplican acceso a API.
4. Valida entradas en el límite adecuado y conserva mensajes de error útiles.
5. No ocultes fallos con valores por defecto silenciosos ni captures excepciones
   amplias sin manejarlas.
6. Añade o ajusta pruebas para el comportamiento afectado y documenta cualquier
   decisión de dominio nueva.
7. Termina con un resumen conciso: propósito, archivos, pruebas y riesgos.
