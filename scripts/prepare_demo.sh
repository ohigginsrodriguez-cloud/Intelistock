#!/usr/bin/env bash
# Prepara una demo reproducible de IntelliStock sobre Docker Compose.
#
# Requiere definir DEMO_PASSWORD (mínimo 12 caracteres). Opcionales:
#   DEMO_USER       usuario administrador inicial (por defecto demo_admin)
#   DEMO_BUSINESS   nombre del negocio demo (por defecto "Demo IntelliStock")
#
# Es idempotente: si ya existe una cuenta no vuelve a crearla, y solo siembra
# datos cuando el negocio aún no tiene ventas.
#
# Uso:
#   DEMO_PASSWORD='...' ./scripts/prepare_demo.sh
set -euo pipefail

cd "$(dirname "$0")/.."

DEMO_USER="${DEMO_USER:-demo_admin}"
DEMO_BUSINESS="${DEMO_BUSINESS:-Demo IntelliStock}"
: "${DEMO_PASSWORD:?Define DEMO_PASSWORD (mínimo 12 caracteres)}"

psql_cmd() {
  docker compose exec -T db sh -lc \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "$0"' "$1"
}

echo "==> Levantando servicios"
docker compose up -d --build --wait

echo "==> Comprobando si existe una cuenta inicial"
CUENTAS="$(psql_cmd "SELECT count(*) FROM usuarios;")"
if [ "$CUENTAS" = "0" ]; then
  echo "==> Creando usuario y negocio demo"
  docker compose exec -T -e DEMO_PASSWORD="$DEMO_PASSWORD" api \
    python bootstrap_admin.py \
      --nombre-negocio "$DEMO_BUSINESS" \
      --username "$DEMO_USER" \
      --password-env DEMO_PASSWORD
else
  echo "==> Ya existe al menos una cuenta; no se crea otra"
fi

NEGOCIO_ID="$(psql_cmd "SELECT negocio_id FROM negocios WHERE nombre = '${DEMO_BUSINESS//\'/\'\'}' ORDER BY negocio_id LIMIT 1;")"
if [ -z "$NEGOCIO_ID" ]; then
  NEGOCIO_ID="$(psql_cmd "SELECT negocio_id FROM negocios ORDER BY negocio_id LIMIT 1;")"
fi
if [ -z "$NEGOCIO_ID" ]; then
  echo "ERROR: no se encontró un negocio para sembrar datos" >&2
  exit 1
fi

VENTAS="$(psql_cmd "SELECT count(*) FROM ventas WHERE negocio_id = ${NEGOCIO_ID};")"
if [ "$VENTAS" = "0" ]; then
  echo "==> Sembrando datos demo en el negocio ${NEGOCIO_ID}"
  docker compose exec -T api python seed_demo.py --negocio-id "$NEGOCIO_ID"
else
  echo "==> El negocio ${NEGOCIO_ID} ya tiene ventas; no se siembran datos"
fi

echo
echo "Listo. Abre http://localhost:5173 e inicia sesión con:"
echo "  usuario: ${DEMO_USER}"
echo "  negocio: ${DEMO_BUSINESS}"
echo "  contraseña: la que definiste en DEMO_PASSWORD"
