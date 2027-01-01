#!/usr/bin/env bash
# Migrador propio de db/migrations/ (fase 1, bloque 4). Sin dependencias fuera de psql.
#
# Aplica en orden las migraciones numeradas que aún no estén registradas en
# public.esquema_migraciones y anota cada una con la huella SHA-256 de su contenido. Cada
# migración y su registro van en una sola transacción: si una falla, no queda a medias.
#
# Rechaza, antes de tocar la base o sin aplicar nada:
#   - nombres que no cumplan ^[0-9]{4}_[a-z0-9_]+\.sql$ y versiones duplicadas;
#   - migraciones con BEGIN, COMMIT, ROLLBACK, END o START TRANSACTION de nivel superior (el
#     migrador ya las envuelve en una transacción; los cuerpos entre $$ no cuentan);
#   - una migración ya aplicada cuyo contenido cambió (huella distinta): son solo hacia
#     adelante y jamás se editan;
#   - una versión registrada cuyo archivo ya no existe;
#   - una pendiente con versión menor que la última aplicada.
# Idempotente: una segunda corrida no aplica nada. Un candado consultivo por transacción
# impide que dos migradores apliquen lo mismo a la vez (el que llega segundo falla sin dañar).
#
# Uso: PGHOST=… PGPORT=… PGUSER=… PGDATABASE=gobernanza [PGPASSWORD=…] db/aplicar_migraciones.sh
# Variables: las estándar de libpq y, solo para pruebas, DIR_MIGRACIONES (por defecto
# db/migrations).
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="${DIR_MIGRACIONES:-$RAIZ/db/migrations}"
CANDADO=7305120001
PSQL=(psql -X -q -At -v ON_ERROR_STOP=1)

error() { echo "ERROR: $*" >&2; exit 1; }

command -v psql >/dev/null || { echo "ERROR: no se encontró psql" >&2; exit 2; }
[[ -d "$DIR" ]] || { echo "ERROR: no existe $DIR" >&2; exit 2; }

# Texto del archivo sin los cuerpos entre signos de dólar ($$…$$ o $etiqueta$…$etiqueta$).
sin_cuerpos() {
  awk '{
    linea = $0; salida = ""
    while (length(linea) > 0) {
      if (etiqueta != "") {
        p = index(linea, etiqueta)
        if (p == 0) { linea = "" } else { linea = substr(linea, p + length(etiqueta)); etiqueta = "" }
      } else if (match(linea, /\$[A-Za-z_]*\$/)) {
        salida = salida substr(linea, 1, RSTART - 1)
        etiqueta = substr(linea, RSTART, RLENGTH)
        linea = substr(linea, RSTART + RLENGTH)
      } else { salida = salida linea; linea = "" }
    }
    print salida
  }' "$1"
}

# --- Validación de los archivos (sin tocar la base) ----------------------------------------------
mapfile -t ARCHIVOS < <(find "$DIR" -maxdepth 1 -name '*.sql' | sort)
[[ "${#ARCHIVOS[@]}" -gt 0 ]] || error "no hay migraciones en $DIR"
declare -A ARCHIVO_DE=()
for archivo in "${ARCHIVOS[@]}"; do
  nombre="${archivo##*/}"
  [[ "$nombre" =~ ^[0-9]{4}_[a-z0-9_]+\.sql$ ]] || error "nombre de migración inválido: $nombre (debe cumplir ^[0-9]{4}_[a-z0-9_]+\\.sql\$)"
  version="${nombre%%_*}"
  [[ -z "${ARCHIVO_DE[$version]:-}" ]] || error "versión duplicada $version: ${ARCHIVO_DE[$version]} y $nombre"
  ARCHIVO_DE["$version"]="$nombre"
  if sin_cuerpos "$archivo" | grep -qiE '^[[:space:]]*(BEGIN([[:space:]]+(WORK|TRANSACTION|ISOLATION|READ|NOT|DEFERRABLE)[^;]*)?;|BEGIN[[:space:]]*$|COMMIT([[:space:]]+(WORK|TRANSACTION))?[[:space:]]*;|ROLLBACK([[:space:]]+(WORK|TRANSACTION))?[[:space:]]*;|END([[:space:]]+(WORK|TRANSACTION))?[[:space:]]*;|START[[:space:]]+TRANSACTION)'; then
    error "$nombre contiene BEGIN, COMMIT, ROLLBACK, END o START TRANSACTION de nivel superior; el migrador ya la ejecuta en una transacción"
  fi
done

# La tabla de registro se crea bajo el candado y sin privilegios para nadie más.
"${PSQL[@]}" -1 -f - >/dev/null <<SQL
SELECT pg_advisory_xact_lock($CANDADO);
SET LOCAL client_min_messages = warning;
CREATE TABLE IF NOT EXISTS public.esquema_migraciones (
  version     text PRIMARY KEY,
  archivo     text NOT NULL,
  huella      text NOT NULL,
  aplicada_en timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.esquema_migraciones FROM PUBLIC;
-- La tabla de huellas no es de la aplicación: el rol «app» (el de la API) no puede leerla ni
-- alterarla, aunque ALTER DEFAULT PRIVILEGES le conceda las tablas nuevas del esquema. Se revoca en
-- la misma transacción que la crea, sin ventana en la que «app» tenga acceso.
DO \$\$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app') THEN
    REVOKE ALL ON public.esquema_migraciones FROM app;
  END IF;
END
\$\$;
SQL

# --- Primera pasada: nada aplicado puede haber cambiado ni faltar ---------------------------------
declare -A HUELLA_APLICADA=()
ULTIMA=""
while IFS='|' read -r version huella; do
  [[ -n "$version" ]] || continue
  HUELLA_APLICADA["$version"]="$huella"
  [[ "$version" > "$ULTIMA" ]] && ULTIMA="$version"
  [[ -n "${ARCHIVO_DE[$version]:-}" ]] || error "la versión $version está registrada como aplicada pero su archivo ya no existe en $DIR"
done < <("${PSQL[@]}" -c 'SELECT version, huella FROM public.esquema_migraciones ORDER BY version')

aplicar=()
for archivo in "${ARCHIVOS[@]}"; do
  nombre="${archivo##*/}"
  version="${nombre%%_*}"
  huella="$(sha256sum "$archivo" | cut -d' ' -f1)"
  if [[ -n "${HUELLA_APLICADA[$version]:-}" ]]; then
    [[ "${HUELLA_APLICADA[$version]}" == "$huella" ]] \
      || error "la migración $nombre ya fue aplicada con otro contenido (huella registrada ${HUELLA_APLICADA[$version]}, actual $huella). No se edita una migración aplicada: cree una nueva."
  else
    [[ -z "$ULTIMA" || "$version" > "$ULTIMA" ]] \
      || error "la migración pendiente $nombre tiene una versión menor que la última aplicada ($ULTIMA); las migraciones solo avanzan"
    aplicar+=("$archivo")
  fi
done

if [[ "${#aplicar[@]}" -eq 0 ]]; then
  echo "Sin migraciones pendientes (${#ARCHIVOS[@]} ya aplicadas)."
  exit 0
fi

# --- Segunda pasada: cada pendiente, con su registro, en una sola transacción ---------------------
# «cupo_tasa» solo se toca por consumir_cupos() (SECURITY DEFINER de gc_definidor, migración 0005):
# «app» no tiene privilegios sobre ella, aunque ALTER DEFAULT PRIVILEGES se los conceda al crearla.
# Se revoca en la misma transacción de cada migración, sin ventana; infra/vm/arranque.sh lo repite
# en cada arranque porque su GRANT de ALL TABLES los vuelve a otorgar.
REVOCAR_CUPO_TASA="DO \$\$ BEGIN IF to_regclass('public.cupo_tasa') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app') THEN REVOKE ALL ON public.cupo_tasa FROM app; END IF; END \$\$"
# Versión, nombre y huella ya cumplen formatos estrictos (solo dígitos, minúsculas, guion bajo y
# hexadecimal), por lo que se pueden interpolar en el SQL.
for archivo in "${aplicar[@]}"; do
  nombre="${archivo##*/}"
  version="${nombre%%_*}"
  huella="$(sha256sum "$archivo" | cut -d' ' -f1)"
  echo "Aplicando $nombre"
  "${PSQL[@]}" -1 \
    -c "SELECT pg_advisory_xact_lock($CANDADO)" \
    -c "DO \$\$ BEGIN IF EXISTS (SELECT 1 FROM public.esquema_migraciones WHERE version = '$version') THEN RAISE EXCEPTION 'la migración $version ya fue aplicada por otro proceso; reintente'; END IF; END \$\$" \
    -f "$archivo" \
    -c "$REVOCAR_CUPO_TASA" \
    -c "INSERT INTO public.esquema_migraciones (version, archivo, huella) VALUES ('$version', '$nombre', '$huella')" \
    >/dev/null
done
echo "Listo: ${#aplicar[@]} migraciones aplicadas."
