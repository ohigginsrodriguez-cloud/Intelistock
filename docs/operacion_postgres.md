# Operación de PostgreSQL

Compose no convierte por sí solo la base en un despliegue de alta
disponibilidad. Los scripts actuales cubren únicamente PostgreSQL y no
constituyen por sí mismos un plan de continuidad probado.

## Backup

Guarda los dumps fuera del repositorio, con permisos restringidos:

```bash
BACKUP_PASSPHRASE='secreto-obtenido-de-un-gestor' \
BACKUP_DIR=/var/backups/intelistock \
  ./scripts/backup_postgres.sh
```

`backup_postgres.sh` ejecuta `pg_dump`, comprime el SQL y lo cifra con
AES-256-CBC/PBKDF2 en
`intelistock_<UTC>.sql.gz.enc`. Elimina archivos del mismo patrón más antiguos
que `RETENTION_DAYS` (14 por defecto). No detiene servicios, no respalda el
volumen `ml_models`, no genera `SHA256SUMS`, no fija permisos explícitos y no
sube archivos fuera del host.

El operador debe restringir permisos del directorio y programar una copia
cifrada fuera del host con retención y acceso separados. Hasta incorporar los
artefactos ML, una recuperación puede requerir reentrenar modelos.

## Restauración

La comprobación no destructiva para la base operativa es:

```bash
BACKUP_PASSPHRASE='secreto-obtenido-de-un-gestor' \
  ./scripts/restore_postgres_test.sh /var/backups/intelistock/intelistock_UTC.sql.gz.enc
```

`restore_postgres_test.sh` crea una base temporal fija, descifra y restaura el
SQL con `ON_ERROR_STOP`, y después elimina esa base. No valida hashes, API,
login, flujos de negocio ni modelos. Tampoco es un simulacro integral.

`restore_postgres.sh` es un restaurador coordinado heredado que exige un
directorio con `postgres.dump`, `ml_models.tar.gz` y `SHA256SUMS`. Por tanto,
**no puede consumir la salida actual de `backup_postgres.sh`**. Además reemplaza
la base y los modelos configurados, por lo que no debe usarse hasta reconciliar
el formato y validar el procedimiento. Cualquier restauración real debe
reservarse para un incidente aprobado, con ventana, respaldo del estado previo
y aceptación explícita de la pérdida posterior al punto restaurado.
Sigue pendiente ejecutar y registrar un simulacro integral que incluya API,
login, datos y reconstrucción o restauración de modelos, y medir RPO/RTO.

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
