#!/usr/bin/env bash
set -euo pipefail

# Backup coordinado y cifrado: PostgreSQL + artefactos de ML (formato v3).
#
# Produce ${BACKUP_DIR}/intelistock_<UTC>.tar.gpg (OpenPGP simétrico AES-256,
# con protección de integridad: gpg rechaza un archivo modificado) con:
#   postgres.dump              pg_dump en formato personalizado
#   ml_models.tar.gz           artefactos de /app/ml/models
#   ARTEFACTOS_REQUERIDOS.txt  rutas activas referenciadas por el dump
#   MANIFEST.txt               formato, revisión Alembic y conteos
#   SHA256SUMS                 sumas de los archivos anteriores
#
# Consistencia: los artefactos son inmutables, se escriben en una ruta única
# antes de registrarse en la base y la aplicación nunca los borra. Por eso se
# respalda primero la base y después los archivos: todo artefacto referenciado
# por el dump ya existe. Se verifica igualmente contra el propio dump y, si
# falta alguno, el backup falla sin publicar nada.
#
# Clave: BACKUP_PASSPHRASE_FILE (recomendado, archivo 0600) o BACKUP_PASSPHRASE.
# Nunca se pasa por la línea de comandos. Gestión y recuperación de la clave:
# docs/operacion_postgres.md.
#
# Descifrar:  scripts/decrypt_backup.sh <archivo> <directorio-nuevo>
# Verificar:  scripts/restore_postgres_test.sh <archivo>
# Restaurar:  scripts/restore_postgres.sh --confirm <directorio>
umask 077
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
NOMBRE="intelistock_${TIMESTAMP}.tar.gpg"
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=scripts/backup_lib.sh
. "$SCRIPTS/backup_lib.sh"

requerir_clave
command -v gpg >/dev/null || { echo "ERROR: se requiere gpg (paquete gnupg)." >&2; exit 1; }
dc() { docker compose -f "$COMPOSE_FILE" "$@"; }

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
# Trabajo y archivo parcial en el mismo sistema de archivos: la publicación es un rename atómico.
TRABAJO="$(mktemp -d "$BACKUP_DIR/.trabajo-XXXXXX")"
PARCIAL="$BACKUP_DIR/.${NOMBRE}.parcial"
publicado=0
limpiar() {
  rm -rf "$TRABAJO"
  if [ "$publicado" != 1 ]; then rm -f "$PARCIAL"; echo "Backup no publicado." >&2; fi
}
trap limpiar EXIT
trap 'exit 130' INT TERM

# 1. Base de datos (instantánea consistente de pg_dump).
dc exec -T db sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-acl' \
  > "$TRABAJO/postgres.dump"
[ -s "$TRABAJO/postgres.dump" ] || { echo "ERROR: el dump quedó vacío." >&2; exit 1; }

# 2. Lo que el dump exige: revisión y artefactos activos (leídos del propio dump).
dc exec -T db pg_restore --data-only --table=alembic_version -f - < "$TRABAJO/postgres.dump" \
  > "$TRABAJO/alembic.copy"
REVISION="$(awk '/^COPY /{d=1;next} d&&/^\\\.$/{d=0} d{print $1}' "$TRABAJO/alembic.copy" | head -n 1)"
dc exec -T db pg_restore --data-only --table=modelos_artefactos -f - < "$TRABAJO/postgres.dump" \
  | rutas_activas_de_copy > "$TRABAJO/ARTEFACTOS_REQUERIDOS.txt"
rm -f "$TRABAJO/alembic.copy"

# 3. Artefactos (sin temporales de entrenamientos en curso).
dc run --rm --no-deps -T api python -c '
import sys, tarfile
def filtro(info):
    nombre = info.name.rsplit("/", 1)[-1]
    return None if nombre.startswith(".entrenamiento-") else info
with tarfile.open(fileobj=sys.stdout.buffer, mode="w|gz") as t:
    t.add("/app/ml/models", arcname=".", filter=filtro)
' > "$TRABAJO/ml_models.tar.gz"
[ -s "$TRABAJO/ml_models.tar.gz" ] || { echo "ERROR: el archivo de modelos quedó vacío." >&2; exit 1; }

verificar_requeridos "$TRABAJO/ARTEFACTOS_REQUERIDOS.txt" "$TRABAJO/ml_models.tar.gz"

REQUERIDOS="$(grep -c . "$TRABAJO/ARTEFACTOS_REQUERIDOS.txt" || true)"
ARCHIVADOS="$(tar -tzf "$TRABAJO/ml_models.tar.gz" | grep -c '\.joblib$' || true)"
{
  echo "formato=intelistock-backup-v3"
  echo "creado_utc=${TIMESTAMP}"
  echo "alembic=${REVISION:-desconocida}"
  echo "artefactos_requeridos=${REQUERIDOS}"
  echo "artefactos_archivados=${ARCHIVADOS}"
  echo "cifrado=openpgp-aes256"
} > "$TRABAJO/MANIFEST.txt"

CONTENIDO=(postgres.dump ml_models.tar.gz ARTEFACTOS_REQUERIDOS.txt MANIFEST.txt)
(cd "$TRABAJO" && sha256sum "${CONTENIDO[@]}" > SHA256SUMS)

# 4. Cifrado autenticado a un archivo parcial.
tar -C "$TRABAJO" -cf - "${CONTENIDO[@]}" SHA256SUMS | gpg_cifrar "$TRABAJO" > "$PARCIAL"

# 5. Verificación del archivo cifrado antes de publicarlo.
gpg_descifrar "$TRABAJO" < "$PARCIAL" | tar -tf - > "$TRABAJO/lista"
for archivo in "${CONTENIDO[@]}" SHA256SUMS; do
  grep -qx "$archivo" "$TRABAJO/lista" || { echo "ERROR: falta $archivo en el archivo cifrado." >&2; exit 1; }
done

# 6. Publicación atómica.
sync "$PARCIAL" 2>/dev/null || sync
mv -f "$PARCIAL" "$BACKUP_DIR/$NOMBRE"
publicado=1

find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'intelistock_*.tar.gpg' -o -name 'intelistock_*.tar.enc' \) \
  -mtime +"$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name '.intelistock_*.parcial' -mmin +1440 -delete
echo "Backup cifrado creado: $BACKUP_DIR/$NOMBRE"
cat "$TRABAJO/MANIFEST.txt"
