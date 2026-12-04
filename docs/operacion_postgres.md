# Operación de PostgreSQL

Compose no convierte por sí solo la base en un despliegue de alta
disponibilidad. Hay scripts explícitos para backup y restauración coordinada de
PostgreSQL y los artefactos ML:

## Backup

Guarda los dumps fuera del repositorio, con permisos restringidos:

```bash
BACKUP_DIR=/var/backups/intelistock \
  ./scripts/backup_postgres.sh --confirm
```

Se crea un directorio con `postgres.dump`, `ml_models.tar.gz` y `SHA256SUMS`.
Durante la captura se detiene temporalmente el worker para que no cambie el
registro de modelos activos entre el dump y el archivo del volumen. Los archivos
usan permisos `0600`. `BACKUP_DIR` debe tener su propia política de retención y
copia fuera del host.

## Restauración

La restauración es destructiva y exige dos confirmaciones:

```bash
./scripts/restore_postgres.sh --confirm /var/backups/intelistock/intelistock_UTC
```

El script valida hashes, detiene API y worker si estaban activos, restaura la
base y reemplaza el contenido del volumen de modelos. Si algo falla, los
servicios permanecen detenidos para evitar operar con un estado parcial.
Después verifica:

```bash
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
