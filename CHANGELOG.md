# Changelog

## Sin publicar

### Datos y predicción

- Se añadió calendario operativo administrativo y cobertura histórica explícita
  por rango.
- ML solo densifica ceros en fechas abiertas o de horario reducido con cobertura
  confirmada; el stock histórico no confiable dejó de ser una feature.
- Los artefactos antiguos con un contrato de features incompatible devuelven un
  estado seguro en vez de provocar un error interno.
- Los modelos se publican como un lote versionado solo si el worker conserva el
  lease; PostgreSQL registra qué artefacto está activo por producto.
- La predicción expone la unidad del horizonte y puede avanzar únicamente por
  fechas operativas futuras registradas, sin asumir aperturas.
- La suficiencia de entrenamiento cuenta días operativos elegibles por producto,
  no el intervalo calendario entre dos ventas.

### Interfaz y trazabilidad

- Cada cuenta puede cambiar su propia contraseña; las demás sesiones se revocan
  de forma transaccional y el login se serializa para evitar sesiones tardías
  con credenciales anteriores.
- El historial de ventas permite recorrer páginas de 50 registros y vuelve a la
  primera página después de registrar o importar ventas.
- El panel presenta el stock a precio de venta como valor potencial, no como
  costo contable del inventario.
- El sidebar reserva espacio para cerrar sesión, trunca nombres largos y evita
  que «Salir» choque con su borde en escritorio y móvil.
- Se reforzaron objetivos táctiles, nombres accesibles, estados anunciados y
  navegación por teclado del menú móvil.
- La matriz de requisitos fue reconciliada literalmente con la especificación
  original: RF-1 a RF-4 se separan del catálogo de ejemplo RF-01 a RF-16 y no se
  presentan alertas ni recomendaciones sin reglas aprobadas.
- La importación histórica muestra formato y plantilla, valida el archivo antes
  de escribir, presenta filas omitidas y exige confirmación.
- El historial permite expandir cada ticket para consultar productos, cantidades
  y precios, y aclara cómo se agrupan los archivos que no incluyen ID de ticket.
- Administradores y superadministradores disponen de catálogo para crear
  productos con stock inicial y editar su nombre o precio.
- Se añadió captura manual de tickets históricos con varias líneas, fecha,
  precios editables, idempotencia y sin descuento de inventario.
- La venta actual admite varios productos en un único ticket, con subtotales y
  descuento atómico de existencias.
- Los desplegables respetan el tema oscuro y mantienen contraste en sus opciones.
- La interfaz permite administrar calendario operativo y confirmar cobertura
  histórica sin modificar ventas ni existencias.
- Se incorporaron pruebas frontend de tabs, modal, calendario y cobertura.

### Mantenimiento

- CI ejecuta también las pruebas frontend.
- La semilla demo requiere un negocio vacío y genera el calendario y cobertura
  necesarios para entrenar.
- Se retiraron el generador destructivo duplicado, el flujo ML experimental
  obsoleto y dependencias frontend no utilizadas.
- Backup y restauración incluyen PostgreSQL, modelos y hashes de integridad.
- Ruff valida imports y errores Python básicos tanto localmente como en CI.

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
