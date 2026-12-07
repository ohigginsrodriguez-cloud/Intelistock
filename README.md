# IntelliStock

Prototipo de inventario para pequeñas y medianas empresas: React/Vite, FastAPI,
PostgreSQL y un módulo experimental de predicción. Está orientado a un **piloto
administrado de 1–3 negocios**, no a producción plena. Incluye inicio de sesión,
aislamiento por membresía e inventario agregado por negocio; no contempla
almacenes o sucursales. Tampoco demuestra objetivos de disponibilidad,
recuperación ni rendimiento.

## Desarrollo con Docker

Requisitos: Docker Engine y Docker Compose.

```bash
cp .env.example .env
docker compose up --build
```

El frontend compilado (Nginx) estará en <http://localhost:5173>, la API en
<http://localhost:8000/docs> y PostgreSQL se conservará en un volumen de Docker.
Nginx redirige `/api` al servicio FastAPI y admite las rutas del frontend.
El contenedor web no incluye Node ni recarga en caliente; para desarrollar la
interfaz con Vite usa `npm run dev` desde `frontend/` sin Docker.
La migración inicial se aplica antes de iniciar la API. Después de migrar, crea
la primera cuenta desde una terminal interactiva:

```bash
docker compose exec api python bootstrap_admin.py --negocio-id 1
```

Para una demo reproducible en un solo paso (levanta Docker, crea la cuenta y
siembra datos si el negocio aún no tiene ventas):

```bash
DEMO_PASSWORD='una-contraseña-de-12-o-más' ./scripts/prepare_demo.sh
```

El script usa por defecto el usuario `demo_admin` y el negocio
`Demo IntelliStock`; puede cambiarlos con `DEMO_USER` y `DEMO_BUSINESS`.
Es idempotente: no crea una segunda cuenta ni resiembra un negocio con ventas.
Para recuperar el acceso sin exponer la contraseña en argumentos:

```bash
docker compose exec api python reset_password.py --username demo_admin
```

Usa `--nombre-negocio "Mi negocio"` en vez de `--negocio-id` si aún no hay
negocios. La cuenta superadministradora inicial tendrá acceso **solo** al negocio
asociado. El comando se desactiva cuando ya existe una cuenta; no hay contraseña
predeterminada, y PostgreSQL impide que dos ejecuciones simultáneas creen dos
primeras cuentas. Los administradores pueden agregar integrantes nuevos o asociar
una cuenta existente desde la pantalla **Integrantes** de su negocio.

Para dar de alta otro negocio en un piloto administrado, ejecuta:

```bash
docker compose exec api python provision_business.py --nombre-negocio "Mi negocio" --username propietario
```

El comando solicita y confirma la contraseña de forma interactiva. Crea una
cuenta nueva como superadministradora del negocio; no asocia una cuenta existente.

En un negocio **nuevo y sin ventas**, se puede cargar información de ejemplo
para calendario, cobertura, ventas y predicción:

```bash
docker compose exec api python seed_demo.py --negocio-id 1
```

La semilla se niega a ejecutarse si el negocio ya tiene ventas. El identificador
debe corresponder al negocio creado durante el bootstrap. Después solicita el
entrenamiento desde **Predicciones**; solo el worker publica modelos activos.
La sesión utiliza cookie HttpOnly y token CSRF para operaciones de escritura.
Cada cuenta puede cambiar su propia contraseña desde **Mi cuenta**. El cambio
conserva la sesión actual y revoca las demás sesiones abiertas de esa cuenta.
Si una persona no puede iniciar sesión, un operador con acceso local al servidor
puede restablecerla sin exponerla en argumentos ni logs:

```bash
docker compose exec api python reset_password.py --username nombre_usuario
```

El comando exige una terminal interactiva, solicita y confirma la contraseña
con entrada oculta, y revoca todas las sesiones de esa cuenta. Este es el
procedimiento de recuperación soportado durante el piloto. Existen endpoints de
recuperación por token, pero aún carecen de entrega del token, interfaz y un
rate limit dedicado; no constituyen recuperación autoservicio completa.
En HTTPS configura `COOKIE_SECURE=1` para la API; el proxy debe servir la API y
el frontend bajo el mismo origen. No expongas esta configuración de Compose,
pensada solo para desarrollo, como despliegue del piloto. La base operativa para
el piloto está en [la guía de despliegue administrado](docs/despliegue_produccion.md).
Cinco fallos
de contraseña para una cuenta existente bloquean nuevos intentos durante
15 minutos; Nginx limita además los intentos por IP a 10 por minuto con
ráfaga de 10. Esto no sustituye controles de abuso para un despliegue
público, y el bloqueo por cuenta puede impedir temporalmente el acceso
legítimo si alguien ataca un usuario conocido.

La semilla es únicamente para desarrollo local y no debe ejecutarse en
producción.

La importación de ventas rechaza con HTTP 409 la repetición exacta de un
archivo para el mismo negocio. No identifica ventas duplicadas en archivos
distintos; consulta los límites en [la matriz de requisitos](docs/requisitos.md).
La pantalla valida antes de importar y ofrece una plantilla. Los archivos CSV o
XLSX requieren `fecha`, `producto`, `cantidad` y `precio_unitario`; el nombre del
producto debe coincidir con el catálogo. Como el formato no incluye ticket, las
filas de una misma fecha se agrupan en una venta histórica expandible.
La captura manual de ventas descuenta stock agregado y registra sus salidas de
inventario en una transacción; un ticket puede incluir varios productos y no
asume un modelo de almacenes. La importación
histórica **no** descuenta existencias.
Los productos nuevos comienzan siempre con stock cero. Administradores y
superadministradores pueden registrar entradas, ajustar el inventario a un
saldo objetivo, dar de baja lógicamente productos y anular por completo ventas
actuales; estas operaciones exigen motivo y quedan auditadas. Los productos
inactivos siguen visibles y admiten ajustes, pero no nuevas ventas ni entradas.
Los históricos no alteran stock y sí pueden referenciar productos inactivos.
Las ventas anuladas restauran existencias y no cuentan como ingresos ni demanda
para ML.

Los administradores registran el calendario operativo y confirman cobertura
histórica por rango. ML solo completa con cero fechas abiertas o de horario
reducido que estén dentro de una cobertura confirmada; cerrado, `sin_dato` y
rangos sin cobertura quedan fuera del entrenamiento.
`POST /ventas/` requiere `Idempotency-Key` (UUID nuevo por venta). Si se pierde
la respuesta, repite la misma clave y contenido: se devuelve el ticket
anterior sin descontar stock de nuevo. Usar la clave con otro contenido
responde 409. El formulario conserva la clave para reintentar una venta fallida.
Las acciones exitosas de sesión, gestión de integrantes, productos y ventas se
guardan en una bitácora sin contraseñas, cookies ni cuerpos de solicitudes.
Administradores y superadministradores gestionan el catálogo y el inventario
desde **Productos**. En **Ventas** también pueden transcribir un ticket
histórico con fecha y varias líneas; conserva precios pasados sin descontar stock.
Los administradores pueden consultar los últimos 100 eventos de su negocio en
`GET /api/negocios/{negocio_id}/auditoria`; acepta `limit` y `offset` para
recorrerlos. El historial de ventas permite navegar desde la interfaz en páginas
de 50 registros; la API admite `limit` y `offset` y devuelve como máximo 100
registros por consulta.
El entrenamiento ML se encola y responde con HTTP 202; `worker` (una sola
réplica en Compose) escribe modelos versionados en el volumen compartido y
activa el lote en PostgreSQL solo si conserva el lease. Al iniciar,
solo recupera trabajos que llevan más de 30 minutos en ejecución; así un error
transitorio o una segunda réplica no roba trabajos recientes. Consulta sus
límites en [la nota de integración ML](backend/INTEGRACION_ML.md).
La predicción declara si el horizonte usa días `operativo` o `calendario`.
El modo operativo no completa fechas futuras ausentes del calendario.
La API registra `duration_ms` por plantilla de ruta y devuelve el encabezado
`Server-Timing`. Los logs de Compose no incluyen URLs con IDs concretos, parámetros,
cookies ni cuerpos. Estas mediciones no demuestran todavía el objetivo de
cinco segundos bajo carga ni la disponibilidad mensual.
El perfil reproducible de carga está en
[docs/pruebas_carga.md](docs/pruebas_carga.md); por defecto solo ejecuta
lecturas y requiere credenciales explícitas.
El backup actual crea únicamente un dump PostgreSQL cifrado en almacenamiento
local: no incluye `ml_models`, hashes de integridad ni copia fuera del host.
Consulta las limitaciones y tareas operativas en
[docs/operacion_postgres.md](docs/operacion_postgres.md).

Detener los servicios: `docker compose down`. Esto conserva los datos. Evita
`docker compose down -v` si quieres conservar la base de datos y los modelos.

## Desarrollo sin Docker

Instala PostgreSQL, copia `backend/.env.example` a `backend/.env` y ajusta
`DATABASE_URL` para tu base local. Instala `backend/requirements.txt`, ejecuta
`alembic upgrade head` desde `backend/` e inicia
`uvicorn main:app --reload --no-access-log` desde `backend/`.
Si ya tenías un `backend/.env` anterior, cambia el prefijo de su URL de
`postgresql+psycopg2://` a `postgresql+psycopg://`: el controlador es Psycopg 3.
En `frontend/`, ejecuta `npm ci` y `npm run dev`; Vite redirige `/api` al backend
local. Un entorno virtual de Python es opcional fuera de Docker y no se usa
dentro de los contenedores. Para pruebas Python usa
`backend/requirements-dev.txt` y ejecuta `pytest` desde `backend/`. En frontend
ejecuta `npm run test`, `npm run lint` y `npm run build`.
Con `DATABASE_URL` de PostgreSQL configurada, las pruebas de integración
crean y eliminan exclusivamente un esquema temporal `test_intelistock_*`:
verifican ventas concurrentes y aislamiento sin modificar los datos existentes.

## Estado y requisitos

- [Changelog](CHANGELOG.md)
- [Handoff del candidato v0.1.0-rc1](docs/handoff_v0.1.0-rc1.md)
- [Alcance validado del candidato](docs/release_candidate_v0.1.0-rc1.md)
- [Matriz de requisitos y decisiones pendientes](docs/requisitos.md)
- [Guía de despliegue del piloto administrado](docs/despliegue_produccion.md)
- [Integración del módulo de predicción](backend/INTEGRACION_ML.md)

La API activa es `backend/main.py`. Los datos de demostración que muestra la
interfaz se retiraron de las vistas autenticadas; si la API falla se muestra un
error y no información inventada. Alertas, `stock_minimo`, `/alertas-stock` y
sugerencias de reorden fueron retirados y no forman parte del piloto; solo
podrían reconsiderarse después de aprobar sus reglas de dominio. Almacenes,
sucursales y devoluciones permanecen fuera del alcance.
