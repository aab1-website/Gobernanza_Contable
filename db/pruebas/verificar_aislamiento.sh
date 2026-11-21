#!/usr/bin/env bash
# Verifica el aislamiento entre empresas y la jerarquía de parámetros.
#
# 1. Crea una base vacía, aplica db/migrations/*.sql en orden (detiene ante el primer error).
# 2. Corre db/pruebas/aislamiento_y_parametros.sql como superusuario.
# 3. Exige cada línea de db/pruebas/aislamiento_y_parametros.esperado y que no haya errores
#    distintos de los esperados. Cualquier diferencia hace fallar la prueba (regla de CLAUDE.md:
#    un resultado distinto del esperado bloquea el cambio de esquema).
#
# Se compara por líneas y no la salida completa porque psql intercala stdout y stderr en un
# orden que varía. Los errores se identifican por la línea del archivo de prueba que los causa.
#
# Uso: PGHOST=… PGUSER=postgres PGPASSWORD=… db/pruebas/verificar_aislamiento.sh
# Variables: PGHOST, PGPORT, PGUSER, PGPASSWORD (las estándar de libpq) y BASE (por defecto
# prueba_aislamiento). La base se borra y se vuelve a crear en cada corrida.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASE="${BASE:-prueba_aislamiento}"
PRUEBA="$RAIZ/db/pruebas/aislamiento_y_parametros.sql"
ESPERADO="$RAIZ/db/pruebas/aislamiento_y_parametros.esperado"
SALIDA="$(mktemp)"
trap 'rm -f "$SALIDA"' EXIT

command -v psql >/dev/null || { echo "ERROR: no se encontró psql" >&2; exit 2; }

# Mientras haya una sola migración, db/schema.sql es su copia de referencia y no puede divergir.
mapfile -t MIGRACIONES < <(find "$RAIZ/db/migrations" -maxdepth 1 -name '[0-9][0-9][0-9][0-9]_*.sql' | sort)
[ "${#MIGRACIONES[@]}" -gt 0 ] || { echo "ERROR: no hay migraciones en db/migrations" >&2; exit 1; }
if [ "${#MIGRACIONES[@]}" -eq 1 ] && ! cmp -s "${MIGRACIONES[0]}" "$RAIZ/db/schema.sql"; then
  echo "ERROR: db/schema.sql difiere de ${MIGRACIONES[0]##*/}; deben ser idénticos mientras haya una sola migración" >&2
  exit 1
fi

psql -X -q -v ON_ERROR_STOP=1 -d postgres -c "DROP DATABASE IF EXISTS $BASE" -c "DROP ROLE IF EXISTS app" -c "CREATE DATABASE $BASE"
for m in "${MIGRACIONES[@]}"; do
  echo "Aplicando ${m##*/}"
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -f "$m" >/dev/null
done

# La prueba fija ON_ERROR_STOP off: los errores esperados son los controles funcionando.
psql -X -d "$BASE" -f "$PRUEBA" 2>&1 \
  | sed -E 's#^psql:[^:]*:([0-9]+): #L\1: #' > "$SALIDA"

fallos=0
while IFS= read -r linea; do
  [ -n "$linea" ] || continue
  if grep -qxF -- "$linea" "$SALIDA"; then
    echo "OK    $linea"
  else
    echo "FALLA $linea"
    fallos=$((fallos + 1))
  fi
done < "$ESPERADO"

errores_esperados="$(grep -c ': ERROR: ' "$ESPERADO" || true)"
errores_reales="$(grep -c ': ERROR: ' "$SALIDA" || true)"
if [ "$errores_reales" -ne "$errores_esperados" ]; then
  echo "FALLA se esperaban $errores_esperados errores y hubo $errores_reales:"
  grep ': ERROR: ' "$SALIDA" || true
  fallos=$((fallos + 1))
fi

psql -X -q -d postgres -c "DROP DATABASE IF EXISTS $BASE" -c "DROP ROLE IF EXISTS app"

if [ "$fallos" -gt 0 ]; then
  echo "Resultado: $fallos diferencias. Salida completa:"
  cat "$SALIDA"
  exit 1
fi
echo "Resultado: las 18 comprobaciones dieron lo esperado."
