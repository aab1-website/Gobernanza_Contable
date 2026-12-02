#!/usr/bin/env bash
# Prueba de integración de enTransaccion (apps/api) contra el esquema real.
#
# 1. Crea una base vacía, aplica db/migrations/*.sql en orden y siembra dos empresas con un flujo
#    cada una (como superusuario, que omite la seguridad a nivel de fila).
# 2. Crea el rol «app» con los permisos de db/pruebas/aislamiento_y_parametros.sql y un rol de
#    login «api_prueba» que es miembro de «app» con NOBYPASSRLS, igual que el rol «api» de la VM
#    (infra/vm/arranque.sh).
# 3. Corre `pnpm pruebas:integracion` (enTransaccion y la identidad de punta a punta: token firmado
#    con una clave de prueba, usuario_por_sub, GET /empresas y X-Empresa-Id) con la conexión de ese rol y lo borra todo al terminar.
#
# Uso: PGHOST=… PGUSER=postgres [PGPASSWORD=…] db/pruebas/probar_api_transaccion.sh
# SOLO sobre un servidor desechable (el contenedor del CI o uno local): crea y borra los roles
# «app», «api_prueba» y «gc_definidor» (lo crea la migración 0003) del clúster; si «app» ya existe, se detiene sin tocar nada.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASE="prueba_api"
command -v psql >/dev/null || { echo "ERROR: no se encontró psql" >&2; exit 2; }

if [ "$(psql -X -At -d postgres -c "SELECT count(*) FROM pg_roles WHERE rolname IN ('app','api_prueba','gc_definidor')")" != "0" ]; then
  echo "ERROR: los roles 'app', 'api_prueba' o 'gc_definidor' ya existen; use un servidor desechable" >&2
  exit 2
fi

# Contraseña efímera del rol de prueba: solo vive en esta ejecución y en memoria del servidor.
CLAVE_PRUEBA="$(head -c 24 /dev/urandom | base64 | tr -d '/+=')"

limpiar() {
  psql -X -q -d postgres >/dev/null 2>&1 <<SQL || true
DROP DATABASE IF EXISTS $BASE;
DROP ROLE IF EXISTS gc_definidor;
DROP ROLE IF EXISTS api_prueba;
DROP ROLE IF EXISTS app;
SQL
}
trap limpiar EXIT

psql -X -q -v ON_ERROR_STOP=1 -d postgres <<SQL
DROP DATABASE IF EXISTS $BASE;
CREATE DATABASE $BASE;
CREATE ROLE app NOLOGIN;
SQL
# La contraseña viaja por stdin de psql, nunca como argumento.
printf "CREATE ROLE api_prueba LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE IN ROLE app PASSWORD '%s';\n" "$CLAVE_PRUEBA" \
  | psql -X -q -v ON_ERROR_STOP=1 -d postgres

for m in "$RAIZ"/db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -f "$m" >/dev/null
done

psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" <<'SQL'
-- Mismos permisos que db/pruebas/aislamiento_y_parametros.sql (líneas 7 y 8).
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO app;
INSERT INTO empresa(id,razon_social,nit) VALUES
  ('11111111-1111-1111-1111-111111111111','Empresa Uno','1'),
  ('22222222-2222-2222-2222-222222222222','Empresa Dos','2');
-- Ana: activa, con membresía en las dos empresas. Beto: activo, solo en la 2. Carla: inactiva con
-- membresía en la 1. Dani: activo pero con la membresía de la 1 desactivada. Eva: activa, sin
-- membresías.
INSERT INTO usuario(id,sub_idp,nombre,activo) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','sub-a','Ana',true),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','sub-b','Beto',true),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc','sub-c','Carla',false),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd','sub-d','Dani',true),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','sub-e','Eva',true);
INSERT INTO membresia(empresa_id,usuario_id,activa) VALUES
  ('11111111-1111-1111-1111-111111111111','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true),
  ('22222222-2222-2222-2222-222222222222','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true),
  ('22222222-2222-2222-2222-222222222222','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',true),
  ('11111111-1111-1111-1111-111111111111','cccccccc-cccc-cccc-cccc-cccccccccccc',true),
  ('11111111-1111-1111-1111-111111111111','dddddddd-dddd-dddd-dddd-dddddddddddd',false);
INSERT INTO flujo(empresa_id,nombre,familia,tratamiento_fiscal) VALUES
  ('11111111-1111-1111-1111-111111111111','Compras E1','costo','iva'),
  ('22222222-2222-2222-2222-222222222222','Compras E2','costo','iva');
SQL

cd "$RAIZ"
IDP_PROYECTO="${IDP_PROYECTO:-proyecto-de-prueba}" PGDATABASE="$BASE" PGUSER=api_prueba PGPASSWORD="$CLAVE_PRUEBA" pnpm pruebas:integracion
