# Candidato v0.1.0-rc1

Fecha de validación: 2026-12-03.

> Documento histórico: la evidencia siguiente corresponde al candidato y no se
> actualiza como si describiera el estado vigente de `main`. Consulta el
> [README](../README.md) y el [changelog](../CHANGELOG.md).

Este candidato congela el alcance del prototipo. A partir de este punto solo
se corrigen defectos del alcance incluido; las funciones nuevas se planifican
para una versión posterior.

## Alcance incluido

- Sesiones HttpOnly, CSRF, Argon2 y límite de intentos.
- Membresías explícitas y roles por negocio.
- Panel administrativo de integrantes y auditoría.
- Productos y stock agregado.
- Ventas manuales atómicas, concurrentes e idempotentes.
- Importación histórica sin descuento de existencias.
- Consultas paginadas de ventas y auditoría.
- Entrenamiento ML en cola persistente con lease y heartbeat.
- Health checks, métricas de duración sin URLs sensibles y Compose local.
- Backup, restauración verificada y limpieza de sesiones expiradas.
- Perfil y resultados de carga local.

## Validación realizada

| Comprobación | Resultado |
| --- | --- |
| Pruebas backend, incluidas PostgreSQL/concurrencia | 36 aprobadas |
| Lint frontend | Aprobado |
| Build frontend | Aprobado |
| Build de imágenes API, worker, migración y web | Aprobado |
| `docker compose config` | Aprobado |
| Migraciones | `20261203_08 (head)` |
| `alembic check` | Sin operaciones pendientes |
| Salud directa, proxy y frontend | Aprobada |
| Backup custom PostgreSQL | Aprobado |
| Restauración en base temporal | 14 tablas y head verificados |
| Login/logout en navegador con fixture temporal | Aprobado |
| Venta manual desde navegador | Aprobada |
| Auditoría administrativa de la venta | Aprobada |
| Limpieza del fixture de aceptación | Sin residuos |

Pytest muestra una advertencia de deprecación de la integración
Starlette/httpx; no afecta el resultado funcional y debe tratarse al actualizar
dependencias.

## Evolución posterior al candidato

Este documento conserva el alcance histórico validado para `v0.1.0-rc1`. Después
de publicar `v0.1.0`, se aplicó el rediseño visual de los flujos existentes sin
cambiar sus contratos backend:

- navegación agrupada por operación, análisis y administración;
- login, resumen, ventas, predicciones, negocio e integrantes rediseñados;
- temas claro y oscuro;
- estados y límites funcionales explícitos;
- revisión de accesibilidad, teclado y responsive.

Por tanto, “rediseño visual completo” permanece en la lista siguiente únicamente
como elemento que estaba fuera del alcance congelado del candidato, no como
descripción del estado actual de `main`.

## Fuera de alcance

- Almacenes, sucursales y transferencias.
- Entradas y ajustes manuales auditables de stock.
- Devoluciones y reversión de ventas.
- Alertas de stock y recomendaciones automáticas de compra.
- Recuperación de acceso por correo u otro canal.
- Reportes y exportaciones definitivos.
- Garantía de precisión del modelo ML.
- SLA de 99,9 % o despliegue productivo.
- Rediseño visual completo.

## Limitaciones conocidas

- Compose está diseñado para desarrollo local.
- La importación solo deduplica el mismo archivo exacto.
- ML sigue siendo experimental: falta validación con datos representativos,
  versionado por lote y política de reentrenamiento.
- La protección de login local no sustituye controles distribuidos.
- La retención de backups, auditoría y sesiones debe programarse en el entorno
  de operación.
- Las reglas de almacenes, devoluciones y alertas siguen pendientes de decisión
  de negocio.

## Criterio para cambios posteriores

Un cambio posterior pertenece a este candidato únicamente si corrige un
defecto reproducible del alcance incluido. Toda capacidad fuera de alcance se
trabaja en otra versión.
