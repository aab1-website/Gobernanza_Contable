#!/usr/bin/env bash
# Prueba de integración de enTransaccion (apps/api) contra el esquema real.
#
# 1. Crea una base vacía, aplica db/migrations/*.sql en orden y db/semillas/*.sql (Bolivia), y siembra
#    dos empresas con un flujo cada una y una tercera con las plantillas copiadas, sus roles y el rol
#    «Administrador de la empresa» (como superusuario, que omite la seguridad a nivel de fila).
# 2. Crea el rol «app» con los permisos de db/pruebas/aislamiento_y_parametros.sql y un rol de
#    login «api_prueba» que es miembro de «app» con NOBYPASSRLS, igual que el rol «api» de la VM
#    (infra/vm/arranque.sh).
# 3. Siembra la «Empresa Cinco» con los guiones de db/admin/ (alta_empresa.sql con la matriz de
#    infra/gcp/matriz-empresa-prueba.json e invitar_persona.sql para tres personas, cada uno dos veces
#    para comprobar que son idempotentes): así quedan probados contra la base real.
# 4. Corre `pnpm pruebas:integracion` (enTransaccion, la identidad de punta a punta y los siete flujos
#    del catálogo por la API) con la conexión de ese rol y lo borra todo al terminar. Las pruebas que
#    cambian datos que ninguna persona puede cambiar (un parámetro global, una regla de la matriz)
#    lo hacen con la conexión del superusuario, que llega en GC_ADMIN_PGUSER y GC_ADMIN_PGPASSWORD.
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

# Semillas de Bolivia (parámetros, controles obligatorios y plantillas de flujos; db/semillas/).
for semilla in "$RAIZ"/db/semillas/[0-9][0-9][0-9][0-9]_*.sql; do
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -f "$semilla" >/dev/null
done

psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" <<'SQL'
-- Mismos permisos que db/pruebas/aislamiento_y_parametros.sql (líneas 7 y 8).
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app;
REVOKE ALL ON cupo_tasa FROM app; -- como infra/vm/arranque.sh: solo consumir_cupos() la toca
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

-- Empresa Tres: la del diseño y los parámetros (bloque 11). Copia las plantillas de Bolivia con
-- sus roles y agrega el rol reservado «Administrador de la empresa». Fran lo tiene vigente; Gus es
-- miembro sin él; Hugo lo tuvo y ya venció; Ivo lo tendrá en el futuro.
INSERT INTO empresa(id,razon_social,nit) VALUES ('33333333-3333-3333-3333-333333333333','Empresa Tres','3');
INSERT INTO usuario(id,sub_idp,nombre,activo) VALUES
  ('ffffffff-ffff-ffff-ffff-ffffffffffff','sub-f','Fran',true),
  ('99999999-9999-9999-9999-999999999999','sub-g','Gus',true),
  ('88888888-8888-8888-8888-888888888888','sub-h','Hugo',true),
  ('77777777-7777-7777-7777-777777777777','sub-i','Ivo',true);
INSERT INTO membresia(empresa_id,usuario_id,activa) VALUES
  ('33333333-3333-3333-3333-333333333333','ffffffff-ffff-ffff-ffff-ffffffffffff',true),
  ('33333333-3333-3333-3333-333333333333','99999999-9999-9999-9999-999999999999',true),
  ('33333333-3333-3333-3333-333333333333','88888888-8888-8888-8888-888888888888',true),
  ('33333333-3333-3333-3333-333333333333','77777777-7777-7777-7777-777777777777',true);
SELECT empresa_copiar_plantillas('33333333-3333-3333-3333-333333333333');
INSERT INTO rol(id,empresa_id,nombre) VALUES
  ('a0a0a0a0-a0a0-a0a0-a0a0-a0a0a0a0a0a0','33333333-3333-3333-3333-333333333333','Administrador de la empresa');
INSERT INTO usuario_rol(empresa_id,usuario_id,rol_id,desde,hasta) VALUES
  ('33333333-3333-3333-3333-333333333333','ffffffff-ffff-ffff-ffff-ffffffffffff','a0a0a0a0-a0a0-a0a0-a0a0-a0a0a0a0a0a0','2020-01-01',NULL),
  ('33333333-3333-3333-3333-333333333333','88888888-8888-8888-8888-888888888888','a0a0a0a0-a0a0-a0a0-a0a0-a0a0a0a0a0a0','2020-01-01','2021-01-01'),
  ('33333333-3333-3333-3333-333333333333','77777777-7777-7777-7777-777777777777','a0a0a0a0-a0a0-a0a0-a0a0-a0a0a0a0a0a0','2099-01-01',NULL);

-- Ejecución (bloque 12): la «Empresa Cuatro», aparte para que las pruebas de ejecución no vean las
-- versiones que publican las de diseño al correr en paralelo. Sol solicita y ejecuta los pasos
-- manuales de Compras (y tiene además «Gerente financiero», para probar que no decide su propia
-- operación); Gina es «Gerente financiero», Gael «Gerente general» y Otto solo «Compras» (rol
-- equivocado para decidir). La matriz de autoridad es la de prueba de
-- infra/gcp/matriz-empresa-prueba.json, con vigencia explícita (el valor por defecto es la fecha UTC).
INSERT INTO empresa(id,razon_social,nit) VALUES ('c4c4c4c4-c4c4-c4c4-c4c4-c4c4c4c4c4c4','Empresa Cuatro','4');
SELECT empresa_copiar_plantillas('c4c4c4c4-c4c4-c4c4-c4c4-c4c4c4c4c4c4');
INSERT INTO usuario(id,sub_idp,nombre,activo) VALUES
  ('a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1','sub-sol','Sol',true),
  ('a2a2a2a2-a2a2-a2a2-a2a2-a2a2a2a2a2a2','sub-gina','Gina',true),
  ('a3a3a3a3-a3a3-a3a3-a3a3-a3a3a3a3a3a3','sub-gael','Gael',true),
  ('a4a4a4a4-a4a4-a4a4-a4a4-a4a4a4a4a4a4','sub-otto','Otto',true);
INSERT INTO membresia(empresa_id,usuario_id,activa)
  SELECT 'c4c4c4c4-c4c4-c4c4-c4c4-c4c4c4c4c4c4', id, true FROM usuario WHERE sub_idp IN ('sub-sol','sub-gina','sub-gael','sub-otto');
INSERT INTO usuario_rol(empresa_id,usuario_id,rol_id,desde)
  SELECT 'c4c4c4c4-c4c4-c4c4-c4c4-c4c4c4c4c4c4', u.id, r.id, '2020-01-01'
    FROM (VALUES ('sub-sol','Solicitante'),('sub-sol','Compras'),('sub-sol','Almacén'),('sub-sol','Contabilidad'),
                 ('sub-sol','Tesorería'),('sub-sol','Gerente financiero'),('sub-gina','Gerente financiero'),
                 ('sub-gael','Gerente general'),('sub-otto','Compras'),('sub-otto','Tesorería')) AS x(sub, rol)
    JOIN usuario u ON u.sub_idp = x.sub
    JOIN rol r ON r.nombre = x.rol AND r.empresa_id = 'c4c4c4c4-c4c4-c4c4-c4c4-c4c4c4c4c4c4';
INSERT INTO regla_autoridad(empresa_id,familia,desde,hasta,rol_id,vigente_desde)
  SELECT 'c4c4c4c4-c4c4-c4c4-c4c4-c4c4c4c4c4c4', x.familia::familia_flujo, x.desde, x.hasta, r.id, '2020-01-01'
    FROM (VALUES ('costo',0,5000,'Jefe de área'),('costo',5000,50000,'Gerente financiero'),
                 ('costo',50000,NULL,'Gerente general'),('ingreso',0,20000,'Jefe de área'),
                 ('ingreso',20000,NULL,'Gerente financiero')) AS x(familia, desde, hasta, rol)
    JOIN rol r ON r.nombre = x.rol AND r.empresa_id = 'c4c4c4c4-c4c4-c4c4-c4c4-c4c4c4c4c4c4';
SQL

# Empresa Cinco (bloque 13): los siete flujos de punta a punta. Se siembra con los guiones de
# administración del bloque 14, tal como se haría en staging: la empresa con la matriz de prueba y
# cuatro personas por «sub» (el localId de Identity Platform), dos veces cada una (idempotencia).
b64() { printf '%s' "$1" | base64 -w0; }
MATRIZ_B64="$(base64 -w0 "$RAIZ/infra/gcp/matriz-empresa-prueba.json")"
for _ in 1 2; do
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v razon_b64="$(b64 'Empresa Cinco')" -v nit=5 \
    -v matriz_b64="$MATRIZ_B64" -f "$RAIZ/db/admin/alta_empresa.sql" >/dev/null
  # sub-e2e-sol solicita y ejecuta los pasos manuales; sub-e2e-dec decide; sub-e2e-adm publica versiones;
  # sub-e2e-pag (Tesorería) ejecuta los pagos: la segregación impide que paguen quien solicita o aprueba.
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v sub=sub-e2e-sol -v nombre_b64="$(b64 'Sol E2E')" -v nit=5 \
    -v roles_b64="$(b64 '["Solicitante","Compras","Almacén","Contabilidad","Tesorería","RRHH","Ventas"]')" \
    -f "$RAIZ/db/admin/invitar_persona.sql" >/dev/null
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v sub=sub-e2e-dec -v nombre_b64="$(b64 'Dec E2E')" -v nit=5 \
    -v roles_b64="$(b64 '["Jefe de área","Gerente financiero","Gerente general","Contabilidad","Tesorería"]')" \
    -f "$RAIZ/db/admin/invitar_persona.sql" >/dev/null
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v sub=sub-e2e-pag -v nombre_b64="$(b64 'Pag E2E')" -v nit=5 \
    -v roles_b64="$(b64 '["Tesorería"]')" \
    -f "$RAIZ/db/admin/invitar_persona.sql" >/dev/null
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v sub=sub-e2e-adm -v nombre_b64="$(b64 'Adm E2E')" -v nit=5 \
    -v roles_b64="$(b64 '["Administrador de la empresa"]')" \
    -f "$RAIZ/db/admin/invitar_persona.sql" >/dev/null
done

# Empresa Seis (bloque 19): la gobernanza de punta a punta (roles, personas, matriz y cambios en la
# cadena). Dos administradores, un miembro con rol de solicitante y otro que las pruebas dan de baja.
for _ in 1 2; do
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v razon_b64="$(b64 'Empresa Seis')" -v nit=6 \
    -v matriz_b64="$MATRIZ_B64" -f "$RAIZ/db/admin/alta_empresa.sql" >/dev/null
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v sub=sub-g6-adm1 -v nombre_b64="$(b64 'Adm Uno G6')" -v nit=6 \
    -v roles_b64="$(b64 '["Administrador de la empresa"]')" \
    -f "$RAIZ/db/admin/invitar_persona.sql" >/dev/null
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v sub=sub-g6-adm2 -v nombre_b64="$(b64 'Adm Dos G6')" -v nit=6 \
    -v roles_b64="$(b64 '["Administrador de la empresa"]')" \
    -f "$RAIZ/db/admin/invitar_persona.sql" >/dev/null
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v sub=sub-g6-mie -v nombre_b64="$(b64 'Miembro G6')" -v nit=6 \
    -v roles_b64="$(b64 '["Solicitante"]')" \
    -f "$RAIZ/db/admin/invitar_persona.sql" >/dev/null
  psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -v sub=sub-g6-baja -v nombre_b64="$(b64 'Baja G6')" -v nit=6 \
    -v roles_b64="$(b64 '[]')" \
    -f "$RAIZ/db/admin/invitar_persona.sql" >/dev/null
done

cd "$RAIZ"
# La conexión del superusuario, solo para las pruebas que cambian datos globales o la matriz.
export GC_ADMIN_PGUSER="${PGUSER:-postgres}"
export GC_ADMIN_PGPASSWORD="${PGPASSWORD:-}"
IDP_PROYECTO="${IDP_PROYECTO:-proyecto-de-prueba}" PGDATABASE="$BASE" PGUSER=api_prueba PGPASSWORD="$CLAVE_PRUEBA" pnpm pruebas:integracion
