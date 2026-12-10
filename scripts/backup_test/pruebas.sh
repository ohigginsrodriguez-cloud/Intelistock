#!/usr/bin/env bash
# Pruebas del ciclo de backup sobre el proyecto Compose desechable intelistock-backuptest.
# Lo invoca run.sh con TRABAJO_PRUEBA (directorio con compose.yml, clave y backups/).
set -uo pipefail
S="$(cd "$(dirname "$0")/.." && pwd)"
cd "${TRABAJO_PRUEBA:?Ejecuta scripts/backup_test/run.sh}"
export COMPOSE_FILE=compose.yml BACKUP_PASSPHRASE_FILE=./clave
dc() { docker compose -f compose.yml "$@"; }
psqlq() { dc exec -T db psql -U intelistock -d intelistock -tAc "$1"; }
ok=0; fallas=0
resultado() { if [ "$1" = 0 ]; then echo "PASA  $2"; ok=$((ok+1)); else echo "FALLA $2"; fallas=$((fallas+1)); fi; }
BK="$(ls backups/intelistock_*.tar.gpg | tail -1)"
rm -rf out && mkdir out

# A. Descifrado y verificación
bash $S/decrypt_backup.sh "$BK" out/a >/dev/null 2>&1; resultado $? "descifra y verifica sumas y artefactos requeridos"

# B. Archivo alterado: gpg lo rechaza y no queda nada extraído
cp "$BK" out/alterado.tar.gpg
python3 - out/alterado.tar.gpg <<'EOF'
import sys
p = sys.argv[1]; b = bytearray(open(p, "rb").read()); b[len(b) // 2] ^= 0x01; open(p, "wb").write(bytes(b))
EOF
bash $S/decrypt_backup.sh out/alterado.tar.gpg out/b >/dev/null 2>&1; r=$?
[ "$r" != 0 ] && [ -z "$(ls -A out/b 2>/dev/null)" ]; resultado $? "un byte alterado se rechaza y no se conserva nada"

# C. Clave incorrecta
printf 'otra-clave' > out/mala && chmod 600 out/mala
BACKUP_PASSPHRASE_FILE=out/mala bash $S/decrypt_backup.sh "$BK" out/c >/dev/null 2>&1; [ $? != 0 ]; resultado $? "clave incorrecta se rechaza"

# D. Restauración no destructiva en base temporal
bash $S/restore_postgres_test.sh "$BK" > out/d.log 2>&1; r=$?
grep -q "4 artefactos activos presentes" out/d.log; resultado $(( r || $? )) "restauración temporal: base y 4 artefactos activos"
[ "$(psqlq "select count(*) from pg_database where datname='intelistock_restore_check'")" = 0 ]; resultado $? "la base temporal se elimina al terminar"

# E. Falta un artefacto referenciado: el backup falla y no publica nada
RUTA="$(psqlq "select ruta_relativa from modelos_artefactos where activo order by 1 limit 1")"
dc exec -T api sh -c "mv /app/ml/models/$RUTA /app/ml/models/$RUTA.apartado"
antes="$(ls -A backups | wc -l)"
BACKUP_DIR=./backups bash $S/backup_postgres.sh > out/e.log 2>&1; r=$?
despues="$(ls -A backups | wc -l)"
dc exec -T api sh -c "mv /app/ml/models/$RUTA.apartado /app/ml/models/$RUTA"
[ "$r" != 0 ] && [ "$antes" = "$despues" ] && grep -q "$RUTA" out/e.log; resultado $? "artefacto faltante: falla, lo nombra y no deja archivos"

# F. Interrupción: SIGTERM a mitad no deja parciales ni temporales
BACKUP_DIR=./backups bash $S/backup_postgres.sh > out/f.log 2>&1 & pid=$!
for _ in $(seq 1 200); do ls -d backups/.trabajo-* >/dev/null 2>&1 && break; sleep 0.02; done
sleep 0.3; kill -TERM "$pid" 2>/dev/null; wait "$pid"; [ $? != 0 ] || echo "(el backup terminó antes de la señal)"
[ "$(ls -A backups | wc -l)" = "$antes" ]; resultado $? "interrupción no publica ni deja parciales"

# G. Restauración completa sobre datos modificados
VENTAS="$(psqlq "select count(*) from ventas")"
psqlq "truncate ventas cascade" >/dev/null
[ "$(psqlq "select count(*) from ventas")" = 0 ] || echo "(no se vaciaron las ventas)"
dc exec -T api sh -c 'rm -rf /app/ml/models/*'
bash $S/decrypt_backup.sh "$BK" out/g >/dev/null 2>&1
printf 'RESTAURAR\n' | bash $S/restore_postgres.sh --confirm out/g > out/g.log 2>&1; r=$?
[ "$r" = 0 ] && [ "$(psqlq "select count(*) from ventas")" = "$VENTAS" ]; resultado $? "restauración completa recupera las $VENTAS ventas"
dc exec -T -e PYTHONPATH=/app api python -c '
from database import SessionLocal
from service.artefactos_service import obtener_rutas_activas
from ml.src.predict import _cargar_artefacto, _artefacto_compatible
with SessionLocal() as db:
    rutas = obtener_rutas_activas(db, 1)
assert rutas and all(r is not None for r in rutas.values()), rutas
for r in rutas.values():
    a = _cargar_artefacto(r)
    assert a is not None
print(len(rutas))
' > out/g2.log 2>&1; resultado $? "tras restaurar, los modelos activos se cargan ($(cat out/g2.log | tail -1))"

# H. Compatibilidad: un backup v2 (AES-CBC) aún se descifra, con aviso
mkdir -p out/v2src && cp out/a/postgres.dump out/a/ml_models.tar.gz out/a/MANIFEST.txt out/v2src/
(cd out/v2src && sha256sum postgres.dump ml_models.tar.gz MANIFEST.txt > SHA256SUMS)
tar -C out/v2src -cf - postgres.dump ml_models.tar.gz MANIFEST.txt SHA256SUMS \
  | openssl enc -aes-256-cbc -salt -pbkdf2 -pass file:./clave -out out/antiguo.tar.enc
bash $S/decrypt_backup.sh out/antiguo.tar.enc out/h > out/h.log 2>&1; r=$?
[ "$r" = 0 ] && grep -q "formato v2 sin cifrado autenticado" out/h.log; resultado $? "backup v2 heredado se descifra con aviso"

# I. La clave no aparece en la línea de comandos de ningún proceso
CLAVE="$(cat clave)"
BACKUP_DIR=./backups bash $S/backup_postgres.sh > out/i.log 2>&1 & pid=$!
vista=0
for _ in $(seq 1 40); do
  if ps -eo args | grep -F -- "$CLAVE" | grep -vq grep; then vista=1; fi
  kill -0 "$pid" 2>/dev/null || break; sleep 0.25
done
wait "$pid"; r=$?
[ "$vista" = 0 ] && [ "$r" = 0 ]; resultado $? "la clave nunca aparece en argumentos de procesos"

echo "Resultado: $ok pasan, $fallas fallan"
