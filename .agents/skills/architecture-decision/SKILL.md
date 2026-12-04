---
name: architecture-decision
description: >-
  Analiza cambios que cruzan frontend, backend, datos, permisos o contratos API
  de IntelliStock. Úsala antes de proponer arquitectura, refactors amplios o
  dependencias nuevas. No usar para correcciones locales de un archivo.
---

# Decisiones de arquitectura

1. Inspecciona primero el contrato y los puntos de entrada existentes; no
   supongas que una pantalla refleja toda la capacidad del backend.
2. Define el problema, alternativas, impacto en compatibilidad, datos,
   autorización, pruebas y operación.
3. Prefiere la alternativa con menor cambio compatible con la arquitectura
   existente: React/Vite, FastAPI, SQLAlchemy y PostgreSQL.
4. No agregues dependencias ni migraciones salvo que el beneficio y la
   alternativa sin dependencia estén justificados.
5. Para reglas de negocio no definidas, detente y formula la decisión pendiente;
   no la inventes.
6. Entrega un plan breve con archivos afectados y criterios verificables antes de
   editar.
