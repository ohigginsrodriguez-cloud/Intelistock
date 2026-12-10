#!/usr/bin/env bash
set -euo pipefail

# Prueba de punta a punta del backup y la restauración en infraestructura
# desechable: proyecto Compose propio (intelistock-backuptest) con su base y su
# volumen de modelos, copia temporal del backend, datos sembrados y modelos
# entrenados con el worker real. No usa ni toca ningún otro proyecto Compose.
#
# Requisitos: Docker, gpg, openssl y una imagen del backend con dependencias
# (por defecto intelistock-fork-api:latest; cámbiala con BACKEND_IMAGE).
#
# Al terminar imprime cómo eliminar el proyecto de prueba (no lo borra solo).
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
BACKEND_IMAGE="${BACKEND_IMAGE:-intelistock-fork-api:latest}"
export TRABAJO_PRUEBA="${TRABAJO_PRUEBA:-$(mktemp -d)}"
cd "$TRABAJO_PRUEBA"

rm -rf backend && cp -r "$REPO/backend" backend && mkdir -p backend/ml/models
cp "$REPO/scripts/backup_test/train_once.py" backend/
cat > compose.yml <<YAML
name: intelistock-backuptest
x-backend: &backend
  image: ${BACKEND_IMAGE}
  environment:
    DATABASE_URL: postgresql+psycopg://intelistock:test-only@db:5432/intelistock
    ML_MODELS_DIR: /app/ml/models
    APP_ENV: development
  volumes:
    - ./backend:/app
    - ${REPO}/scripts:/scripts:ro
    - ml_models:/app/ml/models
  depends_on:
    db:
      condition: service_healthy
services:
  db:
    image: postgres:17-alpine
    environment: { POSTGRES_USER: intelistock, POSTGRES_PASSWORD: test-only, POSTGRES_DB: intelistock }
    healthcheck: { test: ["CMD-SHELL", "pg_isready -U intelistock -d intelistock"], interval: 2s, retries: 30 }
  api: { <<: *backend, command: ["sleep", "infinity"] }
  worker: { <<: *backend, command: ["sleep", "infinity"] }
  migrate: { <<: *backend, command: ["alembic", "upgrade", "head"] }
volumes:
  ml_models:
YAML
( umask 077; head -c 32 /dev/urandom | base64 > clave )

dc() { docker compose -f compose.yml "$@"; }
dc up -d db api worker
dc run --rm --no-deps migrate
if [ "$(dc exec -T db psql -U intelistock -d intelistock -tAc 'select count(*) from usuarios')" = 0 ]; then
  dc exec -T -e E2E_PASSWORD=backup-test-password -e PYTHONPATH=/app api python train_once.py --seed
  dc exec -T -e PYTHONPATH=/app api python train_once.py   # segundo lote: deja artefactos inactivos
fi
COMPOSE_FILE=compose.yml BACKUP_DIR=./backups BACKUP_PASSPHRASE_FILE=./clave "$REPO/scripts/backup_postgres.sh"
bash "$REPO/scripts/backup_test/pruebas.sh"
echo "Directorio de prueba: $TRABAJO_PRUEBA"
echo "Para eliminar el proyecto de prueba: docker compose -f $TRABAJO_PRUEBA/compose.yml down -v"
