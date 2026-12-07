# Despliegue y Operación en Producción (VPS Linux + Docker)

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
- **RPO objetivo:** 24 horas (backup diario automatizado vía `cron` con `scripts/backup_postgres.sh`).
- **RTO objetivo:** < 30 minutos.
- **Backup diario:**
  ```bash
  BACKUP_PASSPHRASE="..." ./scripts/backup_postgres.sh
  ```
- **Prueba de restauración:**
  ```bash
  BACKUP_PASSPHRASE="..." ./scripts/restore_postgres_test.sh ./backups/intelistock_YYYYMMDDTHHMMSSZ.sql.gz.enc
  ```

## 5. Rollback e incidentes
- **Rollback de versión:** `git checkout <tag_o_commit>` y `docker compose -f compose.prod.yml up -d --build`. Si hubo migración de esquema, ejecutar `alembic downgrade -1` antes de bajar la imagen.
- **Monitoreo:** `/live` (proceso vivo) y `/ready` (PostgreSQL accesible).
