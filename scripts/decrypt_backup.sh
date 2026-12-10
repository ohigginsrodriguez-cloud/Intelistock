#!/usr/bin/env bash
set -euo pipefail

# Descifra un backup intelistock_*.tar.enc en un directorio nuevo y verifica
# su integridad. No modifica la base de datos ni los modelos.
ARCHIVO="${1:?Uso: $0 <backup.tar.enc> <directorio-destino>}"
DESTINO="${2:?Uso: $0 <backup.tar.enc> <directorio-destino>}"

if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "ERROR: Define BACKUP_PASSPHRASE." >&2
  exit 1
fi
if [ -e "$DESTINO" ] && [ -n "$(ls -A "$DESTINO" 2>/dev/null)" ]; then
  echo "ERROR: $DESTINO existe y no está vacío." >&2
  exit 1
fi
mkdir -p "$DESTINO"
chmod 700 "$DESTINO"
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$ARCHIVO" \
  | tar -C "$DESTINO" --no-same-owner -xf - postgres.dump ml_models.tar.gz MANIFEST.txt SHA256SUMS
(cd "$DESTINO" && sha256sum --check --strict SHA256SUMS)
cat "$DESTINO/MANIFEST.txt"
echo "Backup descifrado y verificado en: $DESTINO"
