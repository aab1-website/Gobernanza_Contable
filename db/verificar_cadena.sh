#!/usr/bin/env bash
# Verifica la cadena de huellas de la bitácora de una empresa, en solo lectura.
#
# Llama a verificar_cadena() con la empresa indicada como activa, dentro de una transacción de solo
# lectura (PGOPTIONS=-c default_transaction_read_only=on): no puede modificar nada. Imprime
# «integra acciones primera_alterada». Sale con 0 si la cadena es íntegra, con 1 si no lo es y con
# 2 si no pudo verificarla (empresa mal escrita, sin conexión o error de la base).
#
# Uso: PGHOST=… PGUSER=… PGDATABASE=gobernanza db/verificar_cadena.sh EMPRESA_ID
# Variables: las estándar de libpq (PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE).
set -euo pipefail

[ "$#" -eq 1 ] || { echo "Uso: db/verificar_cadena.sh EMPRESA_ID" >&2; exit 2; }
EMPRESA="$1"
[[ "$EMPRESA" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]] \
  || { echo "ERROR: EMPRESA_ID debe ser un UUID (se recibió '$EMPRESA')" >&2; exit 2; }
command -v psql >/dev/null || { echo "ERROR: no se encontró psql" >&2; exit 2; }

export PGOPTIONS="${PGOPTIONS:-} -c default_transaction_read_only=on"
# El valor viaja como variable de psql (ya validado arriba), nunca pegado en el texto de la consulta.
if ! resultado="$(psql -X -At -F ' ' -v ON_ERROR_STOP=1 -v empresa="$EMPRESA" <<'SQL'
BEGIN READ ONLY;
SELECT set_config('app.empresa_id', :'empresa', true) IS NULL;
SELECT integra, acciones, coalesce(primera_alterada::text, 'NULL') FROM verificar_cadena();
COMMIT;
SQL
)"; then
  echo "ERROR: no se pudo verificar la cadena de la empresa $EMPRESA" >&2
  exit 2
fi

# La primera salida (set_config) es «f»; la segunda es el resultado.
linea="$(printf '%s\n' "$resultado" | grep -E '^(t|f) [0-9]+ (NULL|[0-9]+)$' | tail -n 1 || true)"
[ -n "$linea" ] || { echo "ERROR: respuesta inesperada de la base: $resultado" >&2; exit 2; }
echo "empresa $EMPRESA: integra=${linea%% *} acciones=$(cut -d' ' -f2 <<<"$linea") primera_alterada=$(cut -d' ' -f3 <<<"$linea")"
[ "${linea%% *}" = "t" ]
