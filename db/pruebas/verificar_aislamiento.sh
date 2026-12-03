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
# prueba_aislamiento; debe empezar con «prueba_»). La base se borra y se vuelve a crear en
# cada corrida.
#
# SOLO sobre un servidor desechable (el contenedor del CI o uno local): la prueba crea y
# borra los roles «app» y «gc_definidor» (este lo crea la migración 0003) de todo el clúster. Si
# alguno ya existe, el script se detiene sin tocar nada, para no borrar roles reales.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASE="${BASE:-prueba_aislamiento}"
[[ "$BASE" =~ ^prueba_[a-z0-9_]+$ ]] || { echo "ERROR: BASE debe cumplir ^prueba_[a-z0-9_]+\$ (se recibió '$BASE')" >&2; exit 2; }
# Mensajes del servidor sin traducir, para que coincidan con el archivo esperado.
export PGOPTIONS="${PGOPTIONS:-} -c lc_messages=C"
PRUEBA="$RAIZ/db/pruebas/aislamiento_y_parametros.sql"
ESPERADO="$RAIZ/db/pruebas/aislamiento_y_parametros.esperado"
SALIDA="$(mktemp)"
trap 'rm -f "$SALIDA"' EXIT

command -v psql >/dev/null || { echo "ERROR: no se encontró psql" >&2; exit 2; }

# db/schema.sql es el esquema completo: la concatenación, en orden, de todas las migraciones. No
# puede divergir de ellas.
mapfile -t MIGRACIONES < <(find "$RAIZ/db/migrations" -maxdepth 1 -name '[0-9][0-9][0-9][0-9]_*.sql' | sort)
[ "${#MIGRACIONES[@]}" -gt 0 ] || { echo "ERROR: no hay migraciones en db/migrations" >&2; exit 1; }
if ! cat "${MIGRACIONES[@]}" | cmp -s - "$RAIZ/db/schema.sql"; then
  echo "ERROR: db/schema.sql difiere de la concatenación de db/migrations/*.sql; regenérelo con: cat db/migrations/[0-9]*.sql > db/schema.sql" >&2
  exit 1
fi

if [ "$(psql -X -At -d postgres -c "SELECT count(*) FROM pg_roles WHERE rolname IN ('app','gc_definidor')")" != "0" ]; then
  echo "ERROR: los roles 'app' o 'gc_definidor' ya existen en este servidor; use uno desechable (la prueba los crea y los borra)" >&2
  exit 2
fi
# El rol «app» existe antes de migrar, como en la VM (infra/vm/arranque.sh): las migraciones le
# conceden permisos sobre sus funciones.
# Limpieza ante cualquier salida (también si algo falla a medias): la base y los roles que crea la
# prueba. Va después de comprobar que «app» no existía, para no borrar un rol real.
limpiar() {
  psql -X -q -v base="$BASE" -d postgres >/dev/null 2>&1 <<'SQL' || true
DROP DATABASE IF EXISTS :"base";
DROP ROLE IF EXISTS sin_permiso;
DROP ROLE IF EXISTS gc_definidor;
DROP ROLE IF EXISTS app;
SQL
}
trap 'rm -f "$SALIDA"; limpiar' EXIT
psql -X -q -v ON_ERROR_STOP=1 -v base="$BASE" -d postgres <<'SQL'
DROP DATABASE IF EXISTS :"base";
CREATE DATABASE :"base";
CREATE ROLE app NOLOGIN;
SQL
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

# db/verificar_cadena.sh (solo lectura) sobre las cadenas que dejó la prueba: la empresa 1 no tiene
# acciones (íntegra, sale 0) y la 2 tiene la secuencia 2 alterada (sale 1).
export PGDATABASE="$BASE"
if "$RAIZ/db/verificar_cadena.sh" 11111111-1111-1111-1111-111111111111 > /dev/null; then
  echo "OK    verificar_cadena.sh: la empresa 1 es íntegra (sale 0)"
else
  echo "FALLA verificar_cadena.sh: la empresa 1 debía salir 0"; fallos=$((fallos + 1))
fi
if "$RAIZ/db/verificar_cadena.sh" 22222222-2222-2222-2222-222222222222 > /dev/null; then
  echo "FALLA verificar_cadena.sh: la empresa 2 está alterada y debía salir 1"; fallos=$((fallos + 1))
else
  estado=$?
  if [ "$estado" -eq 1 ]; then echo "OK    verificar_cadena.sh: la empresa 2 está alterada (sale 1)"
  else echo "FALLA verificar_cadena.sh: la empresa 2 debía salir 1 y salió $estado"; fallos=$((fallos + 1)); fi
fi

# Concurrencia: 8 sesiones paralelas insertan 5 acciones cada una en la misma empresa (con el rol app
# y la empresa activa, como la API). El candado por empresa debe dejar la secuencia 1..40 sin huecos
# ni repetidos y la cadena íntegra.
EMPRESA_C=44444444-4444-4444-4444-444444444444
psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" >/dev/null <<SQL
INSERT INTO empresa(id,razon_social,nit) VALUES ('$EMPRESA_C','Empresa Concurrente','4');
SELECT empresa_copiar_plantillas('$EMPRESA_C');
INSERT INTO instancia(id,empresa_id,codigo,flujo_version_id,solicitante_id,datos)
  SELECT 'cccccccc-0000-0000-0000-00000000000c',empresa_id,'I-1',id,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}' FROM flujo_version WHERE empresa_id='$EMPRESA_C';
SQL
pids=()
for sesion in 1 2 3 4 5 6 7 8; do
  {
    echo "SET ROLE app; SET app.empresa_id='$EMPRESA_C';"
    for n in 1 2 3 4 5; do
      echo "INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) VALUES ('$EMPRESA_C',0,'cccccccc-0000-0000-0000-00000000000c','Sesión $sesion acción $n','sistema','ok','','');"
    done
  } | psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" >/dev/null &
  pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid" || { echo "FALLA concurrencia: una sesión terminó con error"; fallos=$((fallos + 1)); }; done
resumen="$(psql -X -At -d "$BASE" -c "SELECT count(*)||' '||count(DISTINCT secuencia)||' '||min(secuencia)||' '||max(secuencia) FROM accion WHERE empresa_id='$EMPRESA_C'")"
if [ "$resumen" = "40 40 1 40" ] && "$RAIZ/db/verificar_cadena.sh" "$EMPRESA_C" > /dev/null; then
  echo "OK    concurrencia: 40 acciones de 8 sesiones, secuencia 1..40 sin huecos y cadena íntegra"
else
  echo "FALLA concurrencia: se esperaba '40 40 1 40' con cadena íntegra y hubo '$resumen'"; fallos=$((fallos + 1))
fi

if [ "$fallos" -gt 0 ]; then
  echo "Resultado: $fallos diferencias. Salida completa:"
  cat "$SALIDA"
  exit 1
fi
echo "Resultado: las $(grep -c . "$ESPERADO") líneas de $(basename "$ESPERADO") dieron lo esperado."
