# ADR 0001: Monolito modular

Estado: aceptada (2026-12-09).

**Contexto.** Piloto de 1–3 negocios, un equipo pequeño, una base PostgreSQL.
**Decisión.** Mantener una API FastAPI y un worker en el mismo repositorio, con
dominios separados por routers y servicios, y una SPA React.
**Alternativas.** Microservicios, microfrontends, Next.js: más infraestructura y
coordinación sin un problema que resuelvan hoy.
**Consecuencias.** Despliegue simple y transacciones locales; los límites de
dominio se mantienen por convención y revisiones, no por red.
