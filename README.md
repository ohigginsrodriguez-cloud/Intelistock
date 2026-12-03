# IntellStock

Prototipo de inventario para pequeñas y medianas empresas: React/Vite, FastAPI,
PostgreSQL y un módulo experimental de predicción. **No está listo para producción.**
Todavía faltan inicio de sesión, permisos por negocio, almacenes y pruebas de los
objetivos de disponibilidad y rendimiento.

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
La migración inicial se aplica antes de iniciar la API. En una base **nueva** y
solo para una demostración local, se puede cargar información de ejemplo:

```bash
docker compose exec api python seed_demo.py
```

**No ejecutes `generar_datos_prueba.py` sobre datos propios:** borra el
historial y productos del negocio de ejemplo. El script de semilla tampoco
debe ejecutarse en producción.

La importación de ventas rechaza con HTTP 409 la repetición exacta de un
archivo para el mismo negocio. No identifica ventas duplicadas en archivos
distintos; consulta los límites en [la matriz de requisitos](docs/requisitos.md).

Detener los servicios: `docker compose down`. Esto conserva los datos. Evita
`docker compose down -v` si quieres conservar la base de datos y los modelos.

## Desarrollo sin Docker

Instala PostgreSQL, copia `backend/.env.example` a `backend/.env` y ajusta
`DATABASE_URL` para tu base local. Instala `backend/requirements.txt`, ejecuta
`alembic upgrade head` desde `backend/` e inicia
`uvicorn main:app --reload` desde `backend/`.
Si ya tenías un `backend/.env` anterior, cambia el prefijo de su URL de
`postgresql+psycopg2://` a `postgresql+psycopg://`: el controlador es Psycopg 3.
En `frontend/`, ejecuta `npm ci` y `npm run dev`; Vite redirige `/api` al backend
local. Un entorno virtual de Python es opcional fuera de Docker y no se usa
dentro de los contenedores. Para pruebas Python usa
`backend/requirements-dev.txt` y ejecuta `pytest` desde `backend/`.

## Estado y requisitos

- [Matriz de requisitos y decisiones pendientes](docs/requisitos.md)
- [Integración del módulo de predicción](backend/INTEGRACION_ML.md)

La API activa es `backend/main.py`. Los datos de demostración que muestra la
interfaz cuando la API no responde **no son datos reales**. El backend actual
no proporciona aislamiento entre negocios: no lo publiques en internet.
