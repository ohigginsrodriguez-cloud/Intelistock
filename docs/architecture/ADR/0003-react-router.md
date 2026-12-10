# ADR 0003: Rutas reales con React Router

Estado: aceptada (2026-12-09).

**Contexto.** Navegación por un estado `activeView`: sin URL, atrás/adelante ni
enlaces directos.
**Decisión.** React Router con rutas anidadas y layouts por entorno (negocio,
consola, cuenta, acceso), guardas y carga diferida.
**Alternativas.** TanStack Router (tipado de rutas superior, pero cambio mayor
para el equipo); rutas manuales.
**Consecuencias.** URLs compartibles, filtros en la URL, división de código por
pantalla. El negocio en la URL nunca autoriza: el backend valida.
