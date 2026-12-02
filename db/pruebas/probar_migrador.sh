#!/usr/bin/env bash
# Prueba del migrador db/aplicar_migraciones.sh (fase 1, bloque 4).
#
# Sobre una base desechable «prueba_migrador_<pid>» de un servidor desechable comprueba:
#   1. la primera corrida aplica todo y la segunda no aplica nada (idempotencia);
#   2. una migración nueva sí se aplica en la corrida siguiente;
#   3. una migración que falla no deja ni su tabla ni su registro;
#   4. se rechazan, sin aplicar nada: una aplicada y alterada, una pendiente de versión menor
#      que la última aplicada, una registrada cuyo archivo desapareció, versiones duplicadas,
#      nombres inválidos y BEGIN/COMMIT de nivel superior.
# La base se borra siempre. Variables: las estándar de libpq (PGHOST, PGPORT, PGUSER, …).
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASE="prueba_migrador_$$"
TMP="$(mktemp -d)"
CREO_APP=0
CREO_DEFINIDOR=0
limpiar() {
  psql -X -q -d postgres -c "DROP DATABASE IF EXISTS $BASE" >/dev/null 2>&1 || true
  [[ "$CREO_DEFINIDOR" == "0" ]] || psql -X -q -d postgres -c "DROP ROLE IF EXISTS gc_definidor" >/dev/null 2>&1 || true
  [[ "$CREO_APP" == "0" ]] || psql -X -q -d postgres -c "DROP ROLE IF EXISTS app" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap limpiar EXIT

command -v psql >/dev/null || { echo "ERROR: no se encontró psql" >&2; exit 2; }
fallo() { echo "FALLA $*" >&2; exit 1; }
total="$(find "$RAIZ/db/migrations" -maxdepth 1 -name '[0-9][0-9][0-9][0-9]_*.sql' | wc -l)"

# La migración 0003 crea el rol «gc_definidor» en el clúster: si ya existía, el servidor no es
# desechable y no se toca nada.
if [[ "$(psql -X -At -d postgres -c "SELECT count(*) FROM pg_roles WHERE rolname = 'gc_definidor'")" != "0" ]]; then
  echo "ERROR: el rol 'gc_definidor' ya existe; use un servidor desechable" >&2
  exit 2
fi
CREO_DEFINIDOR=1

# El rol «app» (el de la API) existe antes de migrar, con privilegios por defecto sobre las tablas
# nuevas, como en la VM (infra/vm/arranque.sh). Si ya existe en el servidor no se toca ni se borra.
if [[ "$(psql -X -At -d postgres -c "SELECT count(*) FROM pg_roles WHERE rolname = 'app'")" == "0" ]]; then
  psql -X -q -v ON_ERROR_STOP=1 -d postgres -c "CREATE ROLE app NOLOGIN"
  CREO_APP=1
fi
psql -X -q -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE $BASE"
export PGDATABASE="$BASE"
psql -X -q -v ON_ERROR_STOP=1 -c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app"
registradas() { psql -X -At -c 'SELECT count(*) FROM public.esquema_migraciones'; }

# Una copia fresca de las migraciones reales en $TMP/m.
copia() { rm -rf "$TMP/m"; cp -r "$RAIZ/db/migrations" "$TMP/m"; }
migrar() { DIR_MIGRACIONES="$TMP/m" bash "$RAIZ/db/aplicar_migraciones.sh"; }
# Exige que el migrador falle con un mensaje que contenga $2 y que no cambie lo registrado.
rechaza() {
  local descripcion="$1" texto="$2" antes
  antes="$(registradas)"
  if migrar > "$TMP/salida.txt" 2> "$TMP/error.txt"; then fallo "$descripcion: el migrador lo aceptó"; fi
  grep -qF -- "$texto" "$TMP/error.txt" || fallo "$descripcion: el error no explica la causa: $(cat "$TMP/error.txt")"
  [[ "$(registradas)" == "$antes" ]] || fallo "$descripcion: cambió lo registrado"
  echo "OK    rechazada: $descripcion"
}

# 1. Idempotencia
salida="$(bash "$RAIZ/db/aplicar_migraciones.sh")"
echo "$salida"
[[ "$salida" == *"$total migraciones aplicadas"* ]] || fallo "la primera corrida no aplicó las $total migraciones"
[[ "$(registradas)" == "$total" ]] || fallo "se registraron menos migraciones de las esperadas ($total)"
echo "OK    primera corrida: $total aplicadas y registradas"
# La tabla de huellas no es accesible para «app» pese a los privilegios por defecto.
for privilegio in SELECT INSERT UPDATE DELETE; do
  [[ "$(psql -X -At -c "SELECT has_table_privilege('app', 'public.esquema_migraciones', '$privilegio')")" == "f" ]] \
    || fallo "el rol app tiene $privilegio sobre esquema_migraciones"
done
# Y los privilegios por defecto sí alcanzan a las tablas de la aplicación.
[[ "$(psql -X -At -c "SELECT has_table_privilege('app', 'public.flujo', 'INSERT')")" == "t" ]] \
  || fallo "el rol app no recibió los privilegios por defecto sobre las tablas de la aplicación"
echo "OK    esquema_migraciones inaccesible para app (SELECT, INSERT, UPDATE y DELETE)"
salida="$(bash "$RAIZ/db/aplicar_migraciones.sh")"
[[ "$salida" == Sin\ migraciones\ pendientes* ]] || fallo "la segunda corrida aplicó algo"
echo "OK    segunda corrida: no aplicó nada"

# 2. Migración nueva (versión 0100: deja hueco para probar «versión menor» después)
copia
echo "CREATE TABLE public.prueba_migrador_nueva (id int);" > "$TMP/m/0100_prueba_nueva.sql"
salida="$(migrar)"
[[ "$salida" == *"1 migraciones aplicadas"* ]] || fallo "la migración nueva no se aplicó: $salida"
[[ "$(psql -X -At -c "SELECT to_regclass('public.prueba_migrador_nueva') IS NOT NULL")" == "t" ]] || fallo "la tabla de la migración nueva no existe"
[[ "$(registradas)" == "$((total + 1))" ]] || fallo "la migración nueva no quedó registrada"
echo "OK    migración nueva aplicada y registrada"

# 3. Migración que falla: ni tabla ni registro
echo "CREATE TABLE public.prueba_migrador_fallida (id int); SELECT 1/0;" > "$TMP/m/0101_prueba_fallida.sql"
antes="$(registradas)"
if migrar > /dev/null 2> "$TMP/error.txt"; then fallo "una migración con error fue aceptada"; fi
[[ "$(psql -X -At -c "SELECT to_regclass('public.prueba_migrador_fallida') IS NULL")" == "t" ]] || fallo "la migración fallida dejó su tabla"
[[ "$(registradas)" == "$antes" ]] || fallo "la migración fallida dejó un registro"
echo "OK    migración fallida: sin tabla y sin registro"
rm "$TMP/m/0101_prueba_fallida.sql"

# 4. Rechazos (cada uno parte de una copia sana que ya tiene la 0100 aplicada)
copia; echo "CREATE TABLE public.prueba_migrador_nueva (id int);" > "$TMP/m/0100_prueba_nueva.sql"
echo "-- alterada por la prueba" >> "$TMP/m/0001_esquema_inicial.sql"
rechaza "migración aplicada y alterada" "ya fue aplicada con otro contenido"

copia
rechaza "versión registrada sin archivo (0100)" "ya no existe"

copia; echo "CREATE TABLE public.prueba_migrador_nueva (id int);" > "$TMP/m/0100_prueba_nueva.sql"
echo "SELECT 1;" > "$TMP/m/0050_prueba_antigua.sql"
rechaza "pendiente con versión menor que la última aplicada" "versión menor"

copia; echo "CREATE TABLE public.prueba_migrador_nueva (id int);" > "$TMP/m/0100_prueba_nueva.sql"
echo "SELECT 1;" > "$TMP/m/0200_a.sql"; echo "SELECT 2;" > "$TMP/m/0200_b.sql"
rechaza "versiones duplicadas" "versión duplicada"

copia; echo "CREATE TABLE public.prueba_migrador_nueva (id int);" > "$TMP/m/0100_prueba_nueva.sql"
echo "SELECT 1;" > "$TMP/m/0201_Mala.sql"
rechaza "nombre inválido" "nombre de migración inválido"

for sentencia in "BEGIN;" "COMMIT;" "start transaction;" "END;"; do
  copia; echo "CREATE TABLE public.prueba_migrador_nueva (id int);" > "$TMP/m/0100_prueba_nueva.sql"
  printf '%s\nSELECT 1;\n' "$sentencia" > "$TMP/m/0202_transaccion.sql"
  rechaza "transacción de nivel superior ($sentencia)" "de nivel superior"
done

# BEGIN dentro de un cuerpo $$ no cuenta: la 0001 real los tiene y debe pasar (ya se aplicó arriba).
echo "Resultado: el migrador es idempotente, aplica lo nuevo, no deja migraciones a medias y rechaza lo inválido."
