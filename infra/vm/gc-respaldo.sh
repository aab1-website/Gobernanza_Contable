#!/usr/bin/env bash
# Respaldo diario cifrado de la base `gobernanza` (fase 1, bloque 4).
#
# Lo instala arranque.sh en /usr/local/sbin/gc-respaldo y lo dispara gc-respaldo.timer como
# usuario postgres. Hace: pg_dump -Fc + globales de roles (sin contraseñas) -> tar -> age (clave
# pública) -> Cloud Storage (respaldos/, sin sobrescribir) y publica estado/respaldo.json con la
# huella, el tamaño y las métricas de la base. Ante cualquier error publica resultado "fallo".
# Solo usa curl contra las API REST (sin gcloud). Este guion solo necesita la clave pública, que
# arranque.sh deja en /etc/gc/clave-publica.txt. La privada vive en Secret Manager (versión 1);
# la VM puede leerla, y gc-restauracion la usa en memoria para la prueba diaria.
# Al terminar bien, systemd lanza gc-restauracion (OnSuccess=).
set -euo pipefail
umask 077

[[ -r /etc/gc/entorno ]] && . /etc/gc/entorno
: "${GC_DEPOSITO:?falta GC_DEPOSITO}"
GC_BASE="${GC_BASE:-gobernanza}"
GC_CLAVE_PUBLICA="${GC_CLAVE_PUBLICA:-/etc/gc/clave-publica.txt}"
# Versión fija del secreto con la que se cifra; se registra en respaldo.json.
GC_CLAVE_VERSION=1
URL_METADATOS="${GC_URL_METADATOS:-http://metadata.google.internal/computeMetadata/v1}"
URL_ALMACEN="${GC_URL_ALMACEN:-https://storage.googleapis.com}"

TMP="$(mktemp -d)"
MOTIVO="error no identificado"

token() {
  curl -fsS --retry 3 -H 'Metadata-Flavor: Google' \
    "$URL_METADATOS/instance/service-accounts/default/token" | jq -r .access_token
}

# curl autenticado; el token viaja por un descriptor, no por la lista de argumentos.
gcurl() {
  curl -fsS --retry 3 -H @<(printf 'Authorization: Bearer %s\n' "$(token)") "$@"
}

# Sube un archivo a Cloud Storage. $1 = objeto, $2 = archivo, $3 = tipo, $4 = condición opcional.
subir() {
  local objeto="${1//\//%2F}" extra=""
  [[ -n "${4:-}" ]] && extra="&$4"
  gcurl -X POST -H "Content-Type: $3" -T "$2" -o /dev/null \
    "$URL_ALMACEN/upload/storage/v1/b/$GC_DEPOSITO/o?uploadType=media&name=$objeto$extra"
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

OBJETO=""
FECHA="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

terminar() {
  local rc=$?
  if ((rc != 0)); then
    echo "gc-respaldo: fallo ($MOTIVO)" >&2
    jq -n --arg fecha "$FECHA" --arg objeto "$OBJETO" --arg motivo "$MOTIVO" \
      '{fecha: $fecha, objeto: $objeto, resultado: "fallo", motivo: $motivo}' > "$TMP/fallo.json" \
      && subir estado/respaldo.json "$TMP/fallo.json" application/json || true
  fi
  rm -rf "$TMP"
  exit "$rc"
}
trap terminar EXIT

MOTIVO="no hay clave pública de cifrado"
[[ -s "$GC_CLAVE_PUBLICA" ]]
PUBLICA="$(cat "$GC_CLAVE_PUBLICA")"

# Las métricas deben corresponder al volcado: se miden antes y después, y si la base cambió en
# medio se repite el volcado (hasta 3 veces).
mkdir "$TMP/paquete"
METRICAS=""
for intento in 1 2 3; do
  MOTIVO="no se pudieron leer las métricas de la base"
  antes="$(metricas "$GC_BASE")"
  MOTIVO="pg_dump falló"
  pg_dump -Fc -d "$GC_BASE" -f "$TMP/paquete/$GC_BASE.dump"
  MOTIVO="no se pudieron leer las métricas de la base"
  despues="$(metricas "$GC_BASE")"
  if [[ "$antes" == "$despues" ]]; then METRICAS="$despues"; break; fi
  echo "gc-respaldo: la base cambió durante el volcado (intento $intento); se repite" >&2
done
[[ -n "$METRICAS" ]] || { MOTIVO="la base cambió durante los tres volcados"; false; }
MOTIVO="pg_dumpall de roles falló"
pg_dumpall --globals-only --no-role-passwords -f "$TMP/paquete/globales.sql"
[[ -s "$TMP/paquete/globales.sql" ]] || { MOTIVO="globales.sql quedó vacío"; false; }
read -r TABLAS POLITICAS FORCE_RLS FILAS MIGRACIONES <<< "$METRICAS"

MOTIVO="no se pudo empaquetar o cifrar"
tar -C "$TMP/paquete" -cf "$TMP/paquete.tar" .
OBJETO="respaldos/gobernanza-$(date -u +%Y%m%dT%H%M%SZ).tar.age"
age -r "$PUBLICA" -o "$TMP/respaldo.tar.age" "$TMP/paquete.tar"
SHA256="$(sha256sum "$TMP/respaldo.tar.age" | cut -d' ' -f1)"
BYTES="$(stat -c %s "$TMP/respaldo.tar.age")"

MOTIVO="no se pudo subir el respaldo a Cloud Storage"
subir "$OBJETO" "$TMP/respaldo.tar.age" application/octet-stream ifGenerationMatch=0

MOTIVO="no se pudo publicar estado/respaldo.json"
jq -n --arg fecha "$FECHA" --arg objeto "$OBJETO" --arg sha256 "$SHA256" \
  --argjson bytes "$BYTES" --argjson tablas "$TABLAS" --argjson politicas "$POLITICAS" \
  --argjson force "$FORCE_RLS" --argjson filas "$FILAS" --argjson migraciones "$MIGRACIONES" \
  --argjson clave "$GC_CLAVE_VERSION" \
  '{fecha: $fecha, objeto: $objeto, sha256: $sha256, bytes: $bytes, tablas: $tablas,
    politicas: $politicas, tablas_force_rls: $force, filas: $filas, migraciones: $migraciones,
    clave_version: $clave, resultado: "ok"}' \
  > "$TMP/respaldo.json"
subir estado/respaldo.json "$TMP/respaldo.json" application/json
MOTIVO="terminado"
echo "gc-respaldo: ok $OBJETO ($BYTES bytes, sha256 $SHA256)"
