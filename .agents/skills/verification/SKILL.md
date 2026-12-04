---
name: verification
description: >-
  Verifica cambios de IntelliStock con revisión de diff, pruebas de backend,
  lint/build de frontend y controles de regresión. Úsala antes de entregar,
  integrar o publicar cambios. No usar para implementar una función.
---

# Verificación de cambios

1. Examina `git diff --check` y confirma que el alcance coincide con la tarea.
2. Para backend afectado, ejecuta las pruebas pertinentes. La comprobación base
   es `pytest -q` desde `backend/` o el comando Docker documentado.
3. Para frontend afectado, ejecuta desde `frontend/`:

   ```bash
   npm run lint && npm run build
   ```

4. Revisa especialmente permisos, aislamiento entre negocios, idempotencia,
   stock y contratos de API cuando estén implicados.
5. Si cambia interfaz, comprueba estados de carga/error, tema oscuro, teclado y
   viewport móvil cuando sea aplicable.
6. Reporta los comandos y resultados reales. Si una prueba no puede ejecutarse,
   explica el bloqueo; nunca afirmes que pasó.
