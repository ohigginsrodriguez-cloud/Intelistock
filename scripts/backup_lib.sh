# Funciones compartidas por los scripts de backup (se cargan con `.`).
#
# Cifrado: OpenPGP simétrico (AES-256, S2K SHA-512 iterado) con protección de
# integridad; gpg 2.4 rechaza mensajes modificados o sin protección. Se usa un
# GNUPGHOME temporal: no toca llaveros del usuario ni guarda la clave en caché.

requerir_clave() {
  if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ]; then
    [ -r "$BACKUP_PASSPHRASE_FILE" ] || { echo "ERROR: no se puede leer BACKUP_PASSPHRASE_FILE." >&2; exit 1; }
  elif [ -z "${BACKUP_PASSPHRASE:-}" ]; then
    echo "ERROR: define BACKUP_PASSPHRASE_FILE (recomendado) o BACKUP_PASSPHRASE." >&2
    exit 1
  fi
}

# _gpg <directorio-de-trabajo> [opciones de gpg...]  (lee stdin, escribe stdout)
_gpg() {
  local base="$1"; shift
  local home
  home="$(mktemp -d "$base/.gnupg-XXXXXX")"
  local estado=0
  if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ]; then
    GNUPGHOME="$home" gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback \
      --passphrase-file "$BACKUP_PASSPHRASE_FILE" "$@" || estado=$?
  else
    GNUPGHOME="$home" gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback \
      --passphrase-fd 3 "$@" 3<<<"$BACKUP_PASSPHRASE" || estado=$?
  fi
  gpgconf --homedir "$home" --kill all >/dev/null 2>&1 || true
  rm -rf "$home"
  return "$estado"
}

gpg_cifrar() {
  _gpg "$1" --symmetric --cipher-algo AES256 --s2k-mode 3 --s2k-digest-algo SHA512 \
    --s2k-count 65011712 --compress-algo none --output -
}

gpg_descifrar() {
  _gpg "$1" --decrypt --output -
}

# Lee la salida COPY de `pg_restore --data-only --table=modelos_artefactos -f -`
# e imprime la ruta relativa de cada artefacto activo.
rutas_activas_de_copy() {
  awk '
    /^COPY / {
      cols = $0; sub(/^[^(]*\(/, "", cols); sub(/\).*$/, "", cols)
      n = split(cols, c, ", "); ir = 0; ia = 0
      for (i = 1; i <= n; i++) { if (c[i] == "ruta_relativa") ir = i; if (c[i] == "activo") ia = i }
      if (!ir || !ia) { print "ERROR: columnas inesperadas en modelos_artefactos" > "/dev/stderr"; exit 3 }
      dentro = 1; next
    }
    dentro && /^\\\.$/ { dentro = 0; next }
    dentro { split($0, f, "\t"); if (f[ia] == "t") print f[ir] }
  ' | sort -u
}

# verificar_requeridos <lista> <ml_models.tar.gz>: falla si falta alguno.
verificar_requeridos() {
  local lista="$1" archivo="$2" faltantes
  faltantes="$(tar -tzf "$archivo" | sed 's#^\./##' | sort -u | comm -23 <(sort -u "$lista" | grep . || true) -)"
  if [ -n "$faltantes" ]; then
    echo "ERROR: artefactos activos referenciados por la base que no están en el archivo:" >&2
    printf '  %s\n' $faltantes >&2
    return 1
  fi
}
