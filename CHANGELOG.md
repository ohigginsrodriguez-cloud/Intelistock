# Changelog

## v0.1.0-rc1 — 2026-12-03

Primer candidato con alcance congelado. Sigue siendo un prototipo para
desarrollo y evaluación; no representa un despliegue productivo.

### Seguridad y administración

- Sesiones y permisos aislados por membresía explícita.
- Límite persistente de intentos de login y límite por IP en Nginx.
- Bootstrap inicial serializado para evitar dos primeras cuentas.
- Bitácora administrativa por negocio y vista en el panel de integrantes.
- Limpieza segura de sesiones expiradas.

### Ventas e inventario

- Venta manual transaccional con movimientos de stock.
- Protección contra sobreventa concurrente.
- Reintentos idempotentes mediante `Idempotency-Key`.
- Consultas paginadas de ventas.
- Importaciones históricas sin descuento de existencias.

### Machine learning

- Entrenamiento fuera de la API mediante una cola PostgreSQL.
- Un trabajo activo por negocio.
- Toma concurrente segura, lease, heartbeat y recuperación de trabajos
  abandonados.
- Publicación atómica de artefactos individuales y errores sanitizados.

### Operación y validación

- Duración por plantilla de ruta sin registrar URLs o cuerpos sensibles.
- Pruebas PostgreSQL de aislamiento y concurrencia.
- Perfil de carga reproducible y resultados locales documentados.
- Backup PostgreSQL, restauración verificada y procedimientos operativos.
- Migraciones hasta `20261203_08`.

### Limitaciones

Consulta `docs/release_candidate_v0.1.0-rc1.md` para el alcance excluido y las
limitaciones conocidas.
