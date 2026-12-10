# Operación de PostgreSQL y recuperación

Compose no convierte la base en un despliegue de alta disponibilidad. Estos
scripts cubren respaldo y restauración coordinada de **PostgreSQL y modelos de
predicción**; no sustituyen un plan de continuidad probado.

## Qué se respalda (formato v3)

`backup_postgres.sh` genera `intelistock_<UTC>.tar.gpg`: OpenPGP simétrico
AES-256 (S2K SHA-512 iterado) **con protección de integridad**; gpg rechaza un
archivo modificado o una clave incorrecta. Contenido:

| Archivo | Contenido |
| --- | --- |
| `postgres.dump` | `pg_dump --format=custom` de toda la base |
| `ml_models.tar.gz` | Volumen `ml_models` (`/app/ml/models`), sin temporales de entrenamiento |
| `ARTEFACTOS_REQUERIDOS.txt` | Rutas de los artefactos **activos** que referencia el dump |
| `MANIFEST.txt` | Formato, fecha UTC, revisión Alembic (leída del dump) y conteos |
| `SHA256SUMS` | Sumas de los anteriores |

**No incluye** `.env`, certificados ni secretos: respáldalos aparte.

### Consistencia entre base y modelos

Un entrenamiento escribe cada artefacto en una ruta única
(`runs/<trabajo>-<ejecución>/…`), lo sincroniza a disco (`fsync`) y solo después
lo registra en `modelos_artefactos` dentro de la transacción del trabajo. La
aplicación **nunca borra** artefactos. Por eso el script respalda primero la
base y después los archivos: todo artefacto referenciado por el dump ya existe.
Además lo comprueba: extrae del propio dump las rutas activas y, si falta alguna
en el archivo de modelos, el backup **falla sin publicar nada**. Artefactos
publicados después del dump quedan como archivos extra inofensivos. Si en el
futuro se agrega una limpieza de artefactos, debe borrar solo archivos no
referenciados y coordinarse con este script (p. ej. con un bloqueo consultivo).

### Publicación atómica e interrupciones

Todo se prepara en `BACKUP_DIR/.trabajo-*` (permisos 0700, `umask 077`) y se
cifra a `.intelistock_<UTC>.tar.gpg.parcial`. Antes de publicar se descifra y
lista el archivo cifrado; solo entonces se renombra (operación atómica en el
mismo sistema de archivos). Si el proceso falla o se interrumpe (INT/TERM), se
eliminan trabajo y parcial: nunca queda un backup a medias con nombre final.

```bash
BACKUP_PASSPHRASE_FILE=/etc/intelistock/backup.key BACKUP_DIR=/var/backups/intelistock \
  COMPOSE_FILE=compose.prod.yml ./scripts/backup_postgres.sh
```

Requiere `gpg` (paquete `gnupg`) en el host. Elimina backups (`.tar.gpg` y
`.tar.enc`) más antiguos que `RETENTION_DAYS` (14) y parciales huérfanos de más
de un día. No sube copias fuera del host: prográmalo el operador.

### Clave de cifrado

- Genera una clave larga y aleatoria, p. ej. `head -c 32 /dev/urandom | base64`.
- Guárdala en un archivo `0600` propiedad de la cuenta que ejecuta el backup
  (`BACKUP_PASSPHRASE_FILE`) **y** en un gestor de secretos fuera del servidor.
  Sin ella los backups son irrecuperables.
- Nunca se pasa por la línea de comandos (gpg la lee de un archivo o de un
  descriptor) y gpg usa un directorio temporal propio sin caché de claves.
- Rotación: genera una clave nueva, haz un backup con ella y verifícalo; conserva
  la anterior en el gestor mientras existan backups cifrados con ella.
- `BACKUP_PASSPHRASE` (variable de entorno) sigue disponible, pero puede quedar
  en el historial o en el entorno del proceso; prefiere el archivo.

### Compatibilidad con el formato v2

`decrypt_backup.sh` y `restore_postgres_test.sh` aceptan los backups anteriores
`intelistock_*.tar.enc` (AES-256-CBC sin autenticación) con un aviso: su
integridad depende solo de `SHA256SUMS`. Tras actualizar, genera un backup v3 y
deja expirar los v2.

## Verificación no destructiva

```bash
BACKUP_PASSPHRASE_FILE=/etc/intelistock/backup.key COMPOSE_FILE=compose.prod.yml \
  ./scripts/restore_postgres_test.sh /var/backups/intelistock/intelistock_UTC.tar.gpg
```

Descifra y autentica en un directorio temporal, verifica sumas, restaura el dump
en la base temporal `intelistock_restore_check`, comprueba que **cada artefacto
activo que esa base referencia** está en el archivo de modelos y elimina la base
temporal. No toca la base operativa ni el volumen de modelos. Prográmalo después
de cada backup.

## Restauración coordinada (incidente aprobado)

```bash
BACKUP_PASSPHRASE_FILE=… ./scripts/decrypt_backup.sh intelistock_UTC.tar.gpg /var/restore/intelistock_UTC
COMPOSE_FILE=compose.prod.yml ./scripts/restore_postgres.sh --confirm /var/restore/intelistock_UTC
```

`decrypt_backup.sh` descifra completo antes de extraer; si la autenticación
falla, no conserva nada. `restore_postgres.sh` verifica sumas y artefactos
requeridos, pide escribir `RESTAURAR`, detiene API y worker, reemplaza base y
modelos, aplica migraciones pendientes, ejecuta `alembic check` y solo entonces
reanuda los servicios que estaban activos. Si algo falla, API y worker quedan
detenidos para revisión.

Antes de restaurar: respalda el estado actual y acepta explícitamente la pérdida
posterior al punto restaurado. Después: verifica `/ready`, inicio de sesión, una
venta de prueba en un negocio de pruebas y una predicción.

## Prueba de punta a punta

```bash
./scripts/backup_test/run.sh
```

Levanta un proyecto Compose desechable propio (`intelistock-backuptest`), siembra
datos, entrena modelos reales con el worker, hace un backup v3 y ejecuta 11
comprobaciones: descifrado, archivo alterado, clave incorrecta, restauración
temporal, limpieza de la base temporal, artefacto faltante, interrupción,
restauración completa con `restore_postgres.sh` sobre datos borrados, carga de
los modelos restaurados, compatibilidad v2 y que la clave no aparezca en los
argumentos de ningún proceso.

**Resultado (2026-12-10): 11 de 11 pasan.** No se probó con `compose.prod.yml`
real (Caddy, TLS, recursos de producción) ni se midieron RPO/RTO.

## Sesiones expiradas

```bash
python scripts/cleanup_expired_sessions.py            # simulación
python scripts/cleanup_expired_sessions.py --confirm  # elimina sesiones expiradas
```

No elimina usuarios, membresías ni eventos de auditoría.
