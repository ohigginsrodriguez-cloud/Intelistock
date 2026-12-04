# Flujo de trabajo con OpenCode y Antigravity

Antigravity y OpenCode no comparten una conversación ni se delegan tareas de
forma automática. Se coordinan mediante Git, worktrees y entregas revisables.

## Flujo recomendado

1. Mantener `main` limpio y actualizado.
2. Usar Antigravity en **New worktree mode** para una tarea concreta.
3. Dar a Gemini un rol aislado: exploración, backend, frontend o revisión.
4. Revisar el diff y ejecutar pruebas antes de integrar.
5. Usar OpenCode como segundo revisor o integrador cuando sea útil.

La regla `AGENTS.md` se detecta desde la raíz del repositorio. Las habilidades
y agentes son configuración personal, fuera de Git:

```text
~/.gemini/config/skills/
~/.gemini/config/agents/
```

Para que OpenCode use las mismas habilidades, `~/.agents/skills` es un enlace a
`~/.gemini/config/skills`. La habilidad de coordinación puede invocarse como
`/intelistock-teamwork`.

Las habilidades portables disponibles para Antigravity y OpenCode son:

- `/architecture-decision`: decisiones y cambios transversales;
- `/clean-implementation`: cambios mínimos y mantenibles;
- `/verification`: revisión y pruebas antes de integrar;
- `/focused-investigation`: exploración dirigida con bajo consumo de contexto;
- `/code-review`: segunda revisión independiente sin editar.

Los agentes reutilizables de Antigravity son `explorer`, `backend`, `frontend`
y `verifier`. No se duplican skills en `.opencode/skills/`.

## Primer encargo seguro

Para comprobar que la configuración funciona sin modificar código, crea un
worktree en Antigravity y usa:

```text
Usa la habilidad intelistock-teamwork. Actúa solo como revisor. Explora el
repositorio IntelliStock y entrega: arquitectura, rutas principales, comandos
de prueba y tres riesgos o decisiones de dominio pendientes. No edites
archivos, no ejecutes comandos destructivos, no hagas commit ni push.
```

Después de revisar su respuesta, asigna una tarea pequeña y no solapada a un
agente implementador y otra de revisión a un segundo agente.
