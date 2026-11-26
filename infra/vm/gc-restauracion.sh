#!/usr/bin/env bash
# Prueba diaria de restauración (fase 1, bloque 4).
#
# Lo instala arranque.sh en /usr/local/sbin/gc-restauracion y lo dispara gc-restauracion.timer
# como usuario postgres. Baja el último respaldo según estado/respaldo.json, verifica su huella,
# lo descifra con la clave privada del secreto (solo en memoria), lo restaura en la base de
# prueba `gobernanza_restauracion`, compara sus métricas con las que registró el respaldo y
# publica estado/restauracion.json. La base de prueba y los temporales se borran siempre.
set -euo pipefail
umask 077

[[ -r /etc/gc/entorno ]] && . /etc/gc/entorno
: "${GC_DEPOSITO:?falta GC_DEPOSITO}"
: "${GC_SECRETO:?falta GC_SECRETO}"
: "${GC_PROYECTO:?falta GC_PROYECTO}"
BASE_PRUEBA="gobernanza_restauracion"
URL_METADATOS="${GC_URL_METADATOS:-http://metadata.google.internal/computeMetadata/v1}"
URL_ALMACEN="${GC_URL_ALMACEN:-https://storage.googleapis.com}"
URL_SECRETOS="${GC_URL_SECRETOS:-https://secretmanager.googleapis.com}"

TMP="$(mktemp -d)"
DETALLE="error no identificado"
OBJETO=""
FECHA="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

token() {
  curl -fsS --retry 3 -H 'Metadata-Flavor: Google' \
    "$URL_METADATOS/instance/service-accounts/default/token" | jq -r .access_token
}

gcurl() {
  curl -fsS --retry 3 -H @<(printf 'Authorization: Bearer %s\n' "$(token)") "$@"
}

subir() {
  local objeto="${1//\//%2F}"
  gcurl -X POST -H "Content-Type: $3" -T "$2" -o /dev/null \
    "$URL_ALMACEN/upload/storage/v1/b/$GC_DEPOSITO/o?uploadType=media&name=$objeto"
}

bajar() {
  gcurl -o "$2" "$URL_ALMACEN/storage/v1/b/$GC_DEPOSITO/o/${1//\//%2F}?alt=media"
}

# Clave privada de age, en la versión con la que se cifró el respaldo (nunca «latest»): sale por
# la tubería y nunca toca el disco.
clave_privada() {
  gcurl "$URL_SECRETOS/v1/projects/$GC_PROYECTO/secrets/$GC_SECRETO/versions/$1:access" \
    | jq -r .payload.data | base64 -d
}

# Métricas de una base: tablas y políticas de public, tablas con FORCE RLS, total de filas de las
# tablas de public y migraciones registradas. Siempre cinco enteros separados por espacio.
metricas() {
  local base="$1" migraciones=0 m
  if [[ "$(psql -X -At -d "$base" -c "SELECT to_regclass('public.esquema_migraciones') IS NOT NULL")" == "t" ]]; then
    migraciones="$(psql -X -At -d "$base" -c 'SELECT count(*) FROM public.esquema_migraciones')"
  fi
  m="$(psql -X -At -F ' ' -d "$base" -c "SELECT
      (SELECT count(*) FROM pg_tables WHERE schemaname = 'public'),
      (SELECT count(*) FROM pg_policies WHERE schemaname = 'public'),
      (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relforcerowsecurity),
      (SELECT coalesce(sum((xpath('/row/c/text()', query_to_xml(
          format('SELECT count(*) AS c FROM %I.%I', schemaname, tablename), false, true, '')))[1]::text::bigint), 0)
        FROM pg_tables WHERE schemaname = 'public'),
      $migraciones")"
  [[ "$m" =~ ^[0-9]+(\ [0-9]+){4}$ ]] || { echo "métricas no numéricas: «$m»" >&2; return 1; }
  printf '%s' "$m"
}

terminar() {
  local rc=$? resultado="ok"
  dropdb --if-exists "$BASE_PRUEBA" >/dev/null 2>&1 || true
  if ((rc != 0)); then
    resultado="fallo"
    echo "gc-restauracion: fallo ($DETALLE)" >&2
  fi
  if jq -n --arg fecha "$FECHA" --arg objeto "$OBJETO" --arg resultado "$resultado" \
    --arg detalle "$DETALLE" \
    '{fecha: $fecha, objeto: $objeto, resultado: $resultado, detalle: $detalle}' > "$TMP/estado.json" \
    && subir estado/restauracion.json "$TMP/estado.json" application/json; then
    :
  else
    echo "gc-restauracion: no se pudo publicar estado/restauracion.json" >&2
    ((rc != 0)) || rc=1
  fi
  rm -rf "$TMP"
  exit "$rc"
}
trap terminar EXIT

DETALLE="no se pudo leer estado/respaldo.json"
bajar estado/respaldo.json "$TMP/respaldo.json"
[[ "$(jq -r .resultado "$TMP/respaldo.json")" == "ok" ]] || { DETALLE="el último respaldo no terminó en ok"; exit 1; }
OBJETO="$(jq -r .objeto "$TMP/respaldo.json")"
ESPERADA="$(jq -r .sha256 "$TMP/respaldo.json")"
ESPERADAS="$(jq -r '[.tablas, .politicas, .tablas_force_rls, .filas, .migraciones] | join(" ")' "$TMP/respaldo.json")"
VERSION_CLAVE="$(jq -r '.clave_version // ""' "$TMP/respaldo.json")"
DETALLE="respaldo.json no trae métricas numéricas o la versión de la clave"
[[ "$ESPERADAS" =~ ^[0-9]+(\ [0-9]+){4}$ && "$VERSION_CLAVE" =~ ^[0-9]+$ ]]

DETALLE="no se pudo bajar $OBJETO"
bajar "$OBJETO" "$TMP/respaldo.tar.age"
DETALLE="la huella SHA-256 del objeto no coincide con la registrada"
[[ "$(sha256sum "$TMP/respaldo.tar.age" | cut -d' ' -f1)" == "$ESPERADA" ]]

DETALLE="no se pudo descifrar o desempaquetar el respaldo"
mkdir "$TMP/paquete"
age -d -i <(clave_privada "$VERSION_CLAVE") -o "$TMP/paquete.tar" "$TMP/respaldo.tar.age"
tar -C "$TMP/paquete" -xf "$TMP/paquete.tar"

DETALLE="globales.sql falta o está vacío"
[[ -s "$TMP/paquete/globales.sql" ]]

# Todo rol que nombra el volcado (dueños, permisos, privilegios por defecto) debe estar en
# globales.sql: sin eso, la restauración en una VM nueva fallaría o perdería permisos.
DETALLE="no se pudo leer el volcado para comprobar los roles"
pg_restore --schema-only -f "$TMP/esquema.sql" "$TMP/paquete/"*.dump
mapfile -t ROLES < <(
  sed -nE \
    -e 's/^ALTER .* OWNER TO ("?[A-Za-z0-9_]+"?);$/\1/p' \
    -e 's/^(GRANT|REVOKE) .* (TO|FROM) ("?[A-Za-z0-9_]+"?)( .*)?;$/\3/p' \
    -e 's/^ALTER DEFAULT PRIVILEGES FOR ROLE ("?[A-Za-z0-9_]+"?) .*/\1/p' \
    "$TMP/esquema.sql" | tr -d '"' | sort -u
)
for rol in "${ROLES[@]}"; do
  case "$rol" in PUBLIC | CURRENT_USER | CURRENT_ROLE | SESSION_USER) continue ;; esac
  DETALLE="el rol «$rol» del volcado no está en globales.sql"
  grep -qE "^(CREATE|ALTER) ROLE \"?$rol\"?[ ;]" "$TMP/paquete/globales.sql"
done

DETALLE="pg_restore falló"
dropdb --if-exists "$BASE_PRUEBA"
createdb "$BASE_PRUEBA"
pg_restore --exit-on-error -d "$BASE_PRUEBA" "$TMP/paquete/"*.dump

DETALLE="no se pudieron leer las métricas de la base restaurada"
OBTENIDAS="$(metricas "$BASE_PRUEBA")"
DETALLE="las métricas de la restauración (tablas, políticas, FORCE RLS, migraciones) son «$OBTENIDAS» y se esperaba «$ESPERADAS»"
[[ "$OBTENIDAS" == "$ESPERADAS" ]]

DETALLE="restaurado y verificado: tablas, políticas, FORCE RLS y migraciones coinciden ($OBTENIDAS)"
echo "gc-restauracion: ok $OBJETO"
