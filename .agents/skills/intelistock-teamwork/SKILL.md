---
name: intelistock-teamwork
description: >-
  Coordina tareas de varios agentes en IntelliStock mediante worktrees, roles
  aislados, verificación y entrega revisable. Usar al dividir, implementar o
  revisar trabajo en paralelo. No usar para cambios urgentes de un solo archivo.
---

# Trabajo en equipo para IntelliStock

## Roles

Asigna un único objetivo y alcance por agente:

1. **Exploración/revisión**: solo lectura; identifica archivos, contratos,
   riesgos y pruebas necesarias.
2. **Backend**: FastAPI, SQLAlchemy, permisos, migraciones y pruebas Python.
3. **Frontend**: React, rutas API, CSS, responsive y accesibilidad.
4. **Verificación**: no implementa funcionalidad; ejecuta pruebas, revisa el
   diff y busca regresiones.
5. **Integración**: revisa resultados, resuelve conflictos y decide qué llega a
   `main`. Solo este rol puede solicitar un commit o publicación.

No asignes a dos agentes archivos compartidos como `frontend/src/App.jsx`,
`frontend/src/App.css`, `frontend/src/routes/api.js`, esquemas backend o
documentación de requisitos al mismo tiempo.

## Aislamiento

1. Empieza desde un `main` limpio y actualizado.
2. Crea un worktree por tarea con nombre descriptivo:

   ```bash
   git worktree add ../intelistock-<tarea> -b agent/<tarea>
   ```

3. Da al agente únicamente la ruta de su worktree.
4. No permitas commits, pushes, fusiones ni acciones destructivas sin revisión
   humana.

## Plantilla de encargo

Incluye siempre:

```text
Objetivo:
Alcance permitido:
Fuera de alcance:
Archivos o áreas que no debes tocar:
Validación requerida:
Entrega: resumen, diff, pruebas y riesgos. No hagas push ni fusiones.
```

## Entrega y validación

1. El agente informa archivos cambiados y comandos ejecutados.
2. El verificador revisa `git diff`, permisos, contratos de API y regresiones.
3. Ejecuta las pruebas relevantes:
   - Frontend: `npm run lint && npm run build` desde `frontend/`.
   - Backend: `pytest -q` desde `backend/` o el comando Docker documentado.
4. La integración se hace solo después de aceptar el diff y resultados.
5. Elimina el worktree únicamente cuando su rama ya esté integrada y no haya
   cambios que conservar.
