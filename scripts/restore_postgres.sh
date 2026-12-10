#!/usr/bin/env bash
set -euo pipefail

# Restaura un backup ya descifrado y verificado (scripts/decrypt_backup.sh).
# Usa COMPOSE_FILE si está definido (p. ej. compose.prod.yml); si no, el Compose por defecto.
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=scripts/backup_lib.sh
. "$SCRIPTS/backup_lib.sh"
dc() { docker compose ${COMPOSE_FILE:+-f "$COMPOSE_FILE"} "$@"; }

if [[ "${1:-}" != "--confirm" || -z "${2:-}" ]]; then
  echo "Uso: $0 --confirm /ruta/al/directorio-backup" >&2
  exit 2
fi
directorio="$2"
if [[ ! -d "$directorio" ]]; then
  echo "No existe el directorio de backup: $directorio" >&2
  exit 2
fi
for archivo in postgres.dump ml_models.tar.gz SHA256SUMS; do
  if [[ ! -f "$directorio/$archivo" ]]; then
    echo "Falta $archivo en el backup" >&2
    exit 2
  fi
done
if ! (cd "$directorio" && sha256sum --check --strict --quiet SHA256SUMS); then
  echo "El backup no superó la verificación de integridad" >&2
  exit 2
fi
# v3: todo artefacto activo que la base restaurada referencia debe venir en el archivo.
if [[ -f "$directorio/ARTEFACTOS_REQUERIDOS.txt" ]] \
  && ! verificar_requeridos "$directorio/ARTEFACTOS_REQUERIDOS.txt" "$directorio/ml_models.tar.gz"; then
  exit 2
fi

echo "ADVERTENCIA: restaurar reemplaza la base y los modelos configurados."
read -r -p "Escribe RESTAURAR para continuar: " confirmacion
if [[ "$confirmacion" != "RESTAURAR" ]]; then
  echo "Restauración cancelada" >&2
  exit 1
fi

api_activa=0
worker_activo=0
servicios="$(dc ps --status running --services)"
if grep -qx api <<< "$servicios"; then api_activa=1; fi
if grep -qx worker <<< "$servicios"; then worker_activo=1; fi
dc stop api worker

restauracion_correcta=0
restaurar_servicios() {
  if [[ "$restauracion_correcta" != "1" ]]; then
    echo "La restauración falló; API y worker permanecen detenidos." >&2
    return
  fi
  if [[ "$api_activa" == "1" ]]; then dc start api >/dev/null; fi
  if [[ "$worker_activo" == "1" ]]; then dc start worker >/dev/null; fi
}
trap restaurar_servicios EXIT

dc exec -T db sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --exit-on-error' \
  < "$directorio/postgres.dump"
dc run --rm --no-deps -T api python -c \
  'import pathlib, shutil, sys, tarfile; root=pathlib.Path("/app/ml/models"); root.mkdir(parents=True, exist_ok=True); [(shutil.rmtree(p) if p.is_dir() else p.unlink()) for p in root.iterdir()]; tarfile.open(fileobj=sys.stdin.buffer, mode="r|gz").extractall(root, filter="data")' \
  < "$directorio/ml_models.tar.gz"
dc run --rm --no-deps migrate alembic upgrade head
dc run --rm --no-deps migrate alembic check
restauracion_correcta=1
echo "Restauración coordinada completada. Verifica /health y una predicción."
