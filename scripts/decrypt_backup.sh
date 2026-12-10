#!/usr/bin/env bash
set -euo pipefail

# Descifra un backup en un directorio nuevo y verifica su integridad. No
# modifica la base de datos ni los modelos.
#
#   intelistock_*.tar.gpg  formato v3: cifrado autenticado; si el archivo fue
#                          alterado, gpg falla y no se extrae nada.
#   intelistock_*.tar.enc  formato v2 (heredado): AES-CBC sin autenticación;
#                          la integridad depende de SHA256SUMS. Descífralo y
#                          genera un backup v3 nuevo cuanto antes.
umask 077
ARCHIVO="${1:?Uso: $0 <backup.tar.gpg|backup.tar.enc> <directorio-destino>}"
DESTINO="${2:?Uso: $0 <backup.tar.gpg|backup.tar.enc> <directorio-destino>}"
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=scripts/backup_lib.sh
. "$SCRIPTS/backup_lib.sh"
requerir_clave

if [ -e "$DESTINO" ] && [ -n "$(ls -A "$DESTINO" 2>/dev/null)" ]; then
  echo "ERROR: $DESTINO existe y no está vacío." >&2
  exit 1
fi
mkdir -p "$DESTINO"
chmod 700 "$DESTINO"
completo=0
trap '[ "$completo" = 1 ] || { rm -rf "${DESTINO:?}"/* "${DESTINO:?}"/.[!.]* 2>/dev/null; echo "Descifrado fallido: no se conserva nada." >&2; }' EXIT

case "$ARCHIVO" in
  *.tar.gpg)
    # Se descifra completo antes de extraer: nada se usa si la autenticación falla.
    gpg_descifrar "$DESTINO" < "$ARCHIVO" > "$DESTINO/.contenido.tar"
    tar -C "$DESTINO" --no-same-owner -xf "$DESTINO/.contenido.tar" \
      postgres.dump ml_models.tar.gz ARTEFACTOS_REQUERIDOS.txt MANIFEST.txt SHA256SUMS
    rm -f "$DESTINO/.contenido.tar"
    ;;
  *.tar.enc)
    echo "AVISO: formato v2 sin cifrado autenticado; la integridad depende de SHA256SUMS." >&2
    if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ]; then
      openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$ARCHIVO" > "$DESTINO/.contenido.tar"
    else
      openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$ARCHIVO" > "$DESTINO/.contenido.tar"
    fi
    tar -C "$DESTINO" --no-same-owner -xf "$DESTINO/.contenido.tar" postgres.dump ml_models.tar.gz MANIFEST.txt SHA256SUMS
    rm -f "$DESTINO/.contenido.tar"
    ;;
  *)
    echo "ERROR: extensión no reconocida (se espera .tar.gpg o .tar.enc)." >&2
    exit 1
    ;;
esac

(cd "$DESTINO" && sha256sum --check --strict --quiet SHA256SUMS)
if [ -f "$DESTINO/ARTEFACTOS_REQUERIDOS.txt" ]; then
  verificar_requeridos "$DESTINO/ARTEFACTOS_REQUERIDOS.txt" "$DESTINO/ml_models.tar.gz"
fi
completo=1
cat "$DESTINO/MANIFEST.txt"
echo "Backup descifrado y verificado en: $DESTINO"
