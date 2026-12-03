# Operación de PostgreSQL

Compose no convierte por sí solo la base en un despliegue de alta
disponibilidad. Hay scripts explícitos para backup y restauración:

## Backup

Guarda los dumps fuera del repositorio, con permisos restringidos:

```bash
BACKUP_DIR=/var/backups/intelistock \
  ./scripts/backup_postgres.sh --confirm
```

El archivo usa formato custom de PostgreSQL y permisos `0600`. El directorio
debe tener su propia política de retención y copia fuera del host.

## Restauración

La restauración es destructiva y exige dos confirmaciones:

```bash
./scripts/restore_postgres.sh --confirm /var/backups/intelistock/intelistock_UTC.dump
```

Debe ejecutarse sobre una base detenida para escrituras o una instancia de
recuperación. Después:

```bash
docker compose run --rm --no-deps migrate alembic upgrade head
docker compose run --rm --no-deps migrate alembic check
curl http://127.0.0.1:5173/api/health
```

La restauración no sustituye una prueba periódica: hay que verificar que el
backup se pueda restaurar en una instancia desechable y medir el RPO/RTO
aceptados por el negocio.

## Sesiones expiradas

El mantenimiento puede ejecutarse primero en simulación:

```bash
python scripts/cleanup_expired_sessions.py
```

Para eliminar las sesiones ya expiradas:

```bash
python scripts/cleanup_expired_sessions.py --confirm
```

No elimina usuarios, membresías ni eventos de auditoría.
