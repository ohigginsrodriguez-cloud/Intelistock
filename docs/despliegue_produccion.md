# Despliegue del piloto administrado (VPS Linux + Docker)

Esta guía es una base para operar un piloto de 1–3 negocios. `compose.prod.yml`,
Caddy y los endpoints `/live` y `/ready` no demuestran producción plena,
alta disponibilidad ni SLA.

## 1. Requisitos previos en el VPS
- Docker Engine y Docker Compose v2.
- Dominio apuntando por DNS (registro `A`/`AAAA`) a la IP pública del VPS.
- Puertos `80` y `443` abiertos en el firewall; PostgreSQL (`5432`) **no** se expone al exterior.

## 2. Configuración inicial
1. Copia `.env.example` a `.env` y define valores únicos y seguros:
   - `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`
   - `APP_DOMAIN` (ej. `app.tudominio.com`)
   - `ALLOWED_HOSTS` (ej. `app.tudominio.com`)
   - `CORS_ORIGINS` (ej. `https://app.tudominio.com`)
   - `COOKIE_SECURE=1`
2. Levanta la pila:
   ```bash
   docker compose -f compose.prod.yml up -d --build
   ```
3. Crea el primer superadministrador y negocio:
   ```bash
   docker compose -f compose.prod.yml exec api python bootstrap_admin.py
   ```

## 3. Persistencia y escalado de `worker.py` y artefactos ML
- `worker.py` consume la cola `trabajos_entrenamiento` en PostgreSQL usando `SELECT ... FOR UPDATE SKIP LOCKED` y *leases* de 30 minutos con latidos cada 10 segundos.
- Los artefactos entrenados se almacenan en el volumen `ml_models` (`/app/ml/models`), compartido entre `api` y `worker`.
- Para escalar `worker` a múltiples réplicas en un mismo nodo, el volumen compartido y los *leases* en PostgreSQL evitan colisiones.

## 4. Backups cifrados, restauración y RPO/RTO
- **RPO propuesto, pendiente de aprobación y medición:** 24 horas.
- **RTO propuesto, pendiente de aprobación y simulacro:** 30 minutos.
- **Backup diario:**
  ```bash
  BACKUP_PASSPHRASE_FILE=/etc/intelistock/backup.key ./scripts/backup_postgres.sh
  ```
- **Prueba de restauración:**
  ```bash
  BACKUP_PASSPHRASE_FILE=/etc/intelistock/backup.key ./scripts/restore_postgres_test.sh ./backups/intelistock_YYYYMMDDTHHMMSSZ.tar.gpg
  ```

## 5. Rollback e incidentes
- Ante un defecto, preferir una corrección hacia adelante y mantener imágenes
  compatibles con el esquema desplegado. No usar `alembic downgrade -1` como
  rollback rutinario: una migración inversa puede perder datos o no ser
  compatible con la imagen anterior.
- Restaurar un backup solo con una decisión de incidente y aceptación explícita
  de la pérdida de datos posterior al punto restaurado.
- `/live` comprueba que el proceso vive y `/ready` que PostgreSQL responde; no
  sustituyen monitoreo externo ni una prueba funcional.
- Consultar límites y procedimiento real en
  [Operación de PostgreSQL](operacion_postgres.md).
