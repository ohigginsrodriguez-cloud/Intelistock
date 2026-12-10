# Operación de PostgreSQL y recuperación

Compose no convierte la base en un despliegue de alta disponibilidad. Estos
scripts cubren respaldo y restauración coordinada de **PostgreSQL y modelos de
predicción**; no sustituyen un plan de continuidad probado.

## Qué se respalda

`backup_postgres.sh` genera `intelistock_<UTC>.tar.enc` (AES-256-CBC/PBKDF2)
con el formato `intelistock-backup-v2`:

| Archivo | Contenido |
| --- | --- |
| `postgres.dump` | `pg_dump --format=custom` de toda la base |
| `ml_models.tar.gz` | Volumen `ml_models` (`/app/ml/models`): artefactos publicados |
| `MANIFEST.txt` | Fecha UTC, revisión Alembic y número de artefactos |
| `SHA256SUMS` | Integridad de los tres anteriores |

La base guarda qué artefacto está activo (`modelos_artefactos`) y el volumen
guarda el archivo; por eso ambos se respaldan juntos. **No incluye** `.env`,
certificados ni secretos: respáldalos por separado en un gestor de secretos.

```bash
BACKUP_PASSPHRASE='secreto-de-un-gestor' BACKUP_DIR=/var/backups/intelistock \
  COMPOSE_FILE=compose.prod.yml ./scripts/backup_postgres.sh
```

Elimina backups del mismo patrón más antiguos que `RETENTION_DAYS` (14). No
sube copias fuera del host: prográmalo el operador, con acceso separado.

## Verificación no destructiva

```bash
BACKUP_PASSPHRASE='…' COMPOSE_FILE=compose.prod.yml \
  ./scripts/restore_postgres_test.sh /var/backups/intelistock/intelistock_UTC.tar.enc
```

Descifra en un directorio temporal, verifica `SHA256SUMS`, restaura el dump en
la base temporal `intelistock_restore_check`, lee su revisión Alembic, compara
el número de artefactos con el manifiesto y elimina la base temporal. No toca la
base operativa ni el volumen de modelos.

## Restauración coordinada (incidente aprobado)

```bash
BACKUP_PASSPHRASE='…' ./scripts/decrypt_backup.sh intelistock_UTC.tar.enc /var/restore/intelistock_UTC
COMPOSE_FILE=compose.prod.yml ./scripts/restore_postgres.sh --confirm /var/restore/intelistock_UTC
```

`restore_postgres.sh` verifica sumas, pide escribir `RESTAURAR`, detiene API y
worker, reemplaza base y modelos, aplica migraciones pendientes, ejecuta
`alembic check` y solo entonces reanuda los servicios que estaban activos. Si
algo falla, API y worker quedan detenidos para revisión.

Antes de restaurar: respalda el estado actual y acepta explícitamente la pérdida
posterior al punto restaurado. Después: verifica `/ready`, inicio de sesión, una
venta de prueba en un negocio de pruebas y una predicción. Si los modelos no
corresponden, solicita «Actualizar predicciones» para reentrenar.

## Validación realizada (2026-12-10)

Ida y vuelta del formato v2 sin tocar servicios reales: dump de una base
desechable, empaquetado y cifrado, `decrypt_backup.sh`, restauración con
`pg_restore --exit-on-error` en base temporal (revisión `20261209_21`, 289
ventas, 1 cuenta de plataforma) y detección de un archivo alterado por
`SHA256SUMS`. **Pendiente**: simulacro completo con `compose.prod.yml`
(incluido `restore_postgres.sh`) y medición de RPO/RTO.

## Sesiones expiradas

```bash
python scripts/cleanup_expired_sessions.py            # simulación
python scripts/cleanup_expired_sessions.py --confirm  # elimina sesiones expiradas
```

No elimina usuarios, membresías ni eventos de auditoría.
