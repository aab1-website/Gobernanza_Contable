#!/usr/bin/env bash
# Prepara la base del E2E del CI (bloque 25): la deja LISTA y no la borra, porque el servidor de
# prueba (apps/api/src/prueba/servidor-e2e.ts) se conecta a ella.
#
# 1. Crea la base «gobernanza_e2e» (o la de GC_E2E_BASE), los roles «app» (NOLOGIN) y «api_e2e»
#    (LOGIN, NOBYPASSRLS, miembro de «app», igual que el rol «api» de la VM) y aplica db/migrations/
#    y db/semillas/ (Bolivia).
# 2. Da de alta «Empresa E2E» con db/admin/alta_empresa.sql (sin matriz: la arma Ana en la interfaz)
#    y cuatro personas con db/admin/invitar_persona.sql: Ana solo con «Administrador de la empresa»;
#    Bruno, Carla y Diego sin roles. Sus «sub» son e2e-ana, e2e-bruno, e2e-carla y e2e-diego, los que
#    acuña servidor-e2e (apps/web/src/identidad/prueba.ts).
#
# Uso: GC_E2E_CLAVE_API=… PGHOST=… PGUSER=postgres [PGPASSWORD=…] db/pruebas/preparar_e2e.sh
#   GC_E2E_CLAVE_API  contraseña del rol «api_e2e», hexadecimal (p. ej. `openssl rand -hex 16`); la define
#                     quien llama (efímera, nunca se imprime).
# SOLO sobre un servidor desechable: si «app», «api_e2e» o «gc_definidor» ya existen, se detiene sin
# tocar nada.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASE="${GC_E2E_BASE:-gobernanza_e2e}"
command -v psql >/dev/null || { echo "ERROR: no se encontró psql" >&2; exit 2; }
[[ "$BASE" =~ ^[a-z][a-z0-9_]{0,40}$ ]] || { echo "ERROR: GC_E2E_BASE inválido" >&2; exit 2; }
if [ -z "${GC_E2E_CLAVE_API:-}" ]; then
  echo "ERROR: falta GC_E2E_CLAVE_API (contraseña efímera del rol api_e2e)" >&2
  exit 2
fi
[[ "$GC_E2E_CLAVE_API" =~ ^[0-9a-f]{16,64}$ ]] || { echo "ERROR: GC_E2E_CLAVE_API debe ser hexadecimal (16 a 64 caracteres)" >&2; exit 2; }
if [ "$(psql -X -At -d postgres -c "SELECT count(*) FROM pg_roles WHERE rolname IN ('app','api_e2e','gc_definidor')")" != "0" ]; then
  echo "ERROR: los roles 'app', 'api_e2e' o 'gc_definidor' ya existen; use un servidor desechable" >&2
  exit 2
fi

psql -X -q -v ON_ERROR_STOP=1 -d postgres <<SQL
DROP DATABASE IF EXISTS $BASE;
CREATE DATABASE $BASE;
CREATE ROLE app NOLOGIN;
SQL
# La contraseña viaja por stdin de psql, nunca como argumento; se exige hexadecimal para que no
# pueda alterar el literal SQL.
printf "CREATE ROLE api_e2e LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE IN ROLE app PASSWORD '%s';\n" "$GC_E2E_CLAVE_API" \
  | psql -X -q -v ON_ERROR_STOP=1 -d postgres

for m in "$RAIZ"/db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -f "$m" >/dev/null
done
for semilla in "$RAIZ"/db/semillas/[0-9][0-9][0-9][0-9]_*.sql; do
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -f "$semilla" >/dev/null
done

# Mismos permisos que db/pruebas/aislamiento_y_parametros.sql (líneas 7 y 8).
psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app;
REVOKE ALL ON cupo_tasa FROM app; -- como infra/vm/arranque.sh: solo consumir_cupos() la toca
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO app;
SQL

b64() { printf '%s' "$1" | base64 -w0; }
NIT="9999999"
psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v razon_b64="$(b64 'Empresa E2E')" -v nit="$NIT" \
  -v matriz_b64="$(b64 '[]')" -f "$RAIZ/db/admin/alta_empresa.sql" >/dev/null

invitar() { # sub nombre roles_json
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v sub="$1" -v nombre_b64="$(b64 "$2")" -v nit="$NIT" \
    -v roles_b64="$(b64 "$3")" -f "$RAIZ/db/admin/invitar_persona.sql" >/dev/null
}
invitar e2e-ana Ana '["Administrador de la empresa"]'
invitar e2e-bruno Bruno '[]'
invitar e2e-carla Carla '[]'
invitar e2e-diego Diego '[]'

echo "Base $BASE lista: Empresa E2E (NIT $NIT) con Ana, Bruno, Carla y Diego; rol de conexión api_e2e."
