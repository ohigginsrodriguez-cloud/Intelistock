# Instrucciones para agentes — IntelliStock

## Alcance y seguridad

- Este repositorio es un prototipo; no declares que está listo para producción.
- Nunca borres datos locales, volúmenes de Docker, migraciones ni archivos de
  configuración sin una instrucción explícita.
- No ejecutes `docker compose down -v`, `git reset --hard` ni
  `generar_datos_prueba.py` sobre datos existentes.
- No leas, muestres ni incluyas secretos de `.env`, cookies, tokens o
  contraseñas en resultados, commits o documentación.
- Mantén PostgreSQL, React/Vite y los contratos de API ya existentes salvo que
  la tarea pida cambiar uno de ellos.

## Reglas del dominio

- Una venta actual es un ticket con una o más líneas y descuenta stock de forma
  atómica.
- Una venta histórica, manual o importada, no modifica existencias.
- Solo administradores y superadministradores gestionan el catálogo y cargan
  histórico; los usuarios consultan y registran ventas actuales.
- No inventes reglas para almacenes, devoluciones, ajustes, alertas o
  recomendaciones: documenta cualquier bloqueo de dominio.

## Forma de trabajo

- Antes de editar, inspecciona los archivos afectados y conserva el estilo del
  proyecto.
- Carga una habilidad bajo `.agents/skills/` cuando la tarea sea de
  arquitectura, implementación, revisión o verificación; las instrucciones
  detalladas se mantienen allí para no gastar contexto en cada turno.
- Para cambios funcionales, trabaja en un worktree aislado, no directamente en
  `main`.
- Mantén el alcance de una tarea acotado; no mezcles refactors no relacionados.
- Ejecuta las comprobaciones pertinentes antes de entregar:
  - Frontend: `npm run lint && npm run build` desde `frontend/`.
  - Backend: `pytest -q` desde `backend/` o el comando Docker documentado.
- Informa: archivos modificados, pruebas ejecutadas, resultados y riesgos o
  decisiones pendientes. No hagas `push` ni fusiones a `main` sin aprobación
  explícita.
