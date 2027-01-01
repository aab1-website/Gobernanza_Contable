#!/usr/bin/env bash
# Gobernanza Contable — prueba del criterio de salida de la fase 3 en staging (bloque 25, D-e1 a).
#
# Corre con Playwright, contra https://gobernanza-contable.web.app y con identidad real, el recorrido
# de la sección 5 del plan de la fase 3 (apps/web/e2e/staging/criterio-fase-3.staging.spec.ts):
#  1. Alta de la empresa PRUEBA-FASE3 con db/admin/alta_empresa.sql y SIN matriz (la arma Ana en la
#     interfaz; alta-empresa.sh exige una matriz no vacía, por eso se usa el SQL directamente), y de
#     cuatro personas `.invalid` con invitar_persona.sql: Ana solo con «Administrador de la empresa»;
#     Bruno, Carla y Diego sin roles. Es la única precondición técnica; desde ahí nadie corre nada a mano.
#  2. Contraseñas generadas en memoria y rotadas en cada corrida: nunca se imprimen ni se guardan. Pasan
#     a Playwright por el entorno de su proceso (no por argv). Los códigos TOTP los calcula la
#     especificación con `otpauth` a partir de la clave que muestra la pantalla «Cuenta».
#  3. Sin traza, video ni capturas automáticas de Playwright: guardarían contraseñas, códigos, la clave
#     TOTP y tokens. La evidencia son capturas por paso con máscara sobre la clave, el QR, las
#     contraseñas y el código (decisión de Andres). La salida de Playwright queda en GC_SALIDA (carpeta temporal nueva por defecto; el guion
#     imprime su ruta). Si una prueba falla, la limpieza borra los error-context.md de esa salida.
#  4. Al terminar (también si falla) retira el TOTP de las cuatro personas (retirar-totp.sh), inhabilita
#     sus cuentas de Identity Platform (`disableUser`, que además revoca los tokens de refresco) y las
#     desactiva en la base. Se omiten las personas cuya cuenta no llegó a crearse.
#
# La empresa guarda lo que crea el recorrido (flujo, matriz, instancias): repetir la prueba exige otro
# NIT (GC_NIT=PRUEBA-FASE3-2, por ejemplo). Las cuentas y la membresía se reutilizan o reactivan.
#
# Uso:   bash infra/gcp/probar-criterio-fase3-staging.sh
# Variables: GC_NIT (PRUEBA-FASE3), GC_SALIDA, GC_URL_WEB, APPCHECK_DEBUG_TOKEN (opcional, para App
#   Check en modo `exigir`), y las de lib-alta.sh: GC_PROYECTO, GC_NUMERO, GC_VM, GC_ZONA.
# Requiere: gcloud con sesión, jq, curl, openssl, pnpm, las dependencias instaladas y Chromium de
# Playwright ya presente (el guion no descarga navegadores).
set -euo pipefail
[[ $- == *x* ]] && { echo "No se admite xtrace (expondría secretos)." >&2; exit 2; }
unset BASH_XTRACEFD
umask 077

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
# shellcheck source=infra/gcp/lib-alta.sh
source "$AQUI/lib-alta.sh"

NIT="${GC_NIT:-PRUEBA-FASE3}"
RAZON="Empresa $NIT"
URL_WEB="${GC_URL_WEB:-https://gobernanza-contable.web.app}"
PERSONAS=(ana bruno carla diego)
declare -A CORREO CLAVE ID NOMBRE
for p in "${PERSONAS[@]}"; do
  CORREO[$p]="prueba-fase3-$p@gobernanza-contable.invalid"
  NOMBRE[$p]="${p^} (prueba de la fase 3)"
  CLAVE[$p]=""
  ID[$p]=""
done
ROLES_ANA='["Administrador de la empresa"]'
ROLES_SIN='[]'

validar_nit "$NIT"
[[ "$URL_WEB" =~ ^https://[A-Za-z0-9.-]+$ ]] || fallo "GC_URL_WEB con formato inválido."
requerir_comandos jq curl gcloud openssl base64 pnpm
[ -f "$RAIZ/apps/web/e2e/staging/criterio-fase-3.staging.spec.ts" ] || fallo "Falta la especificación de staging."

SALIDA="${GC_SALIDA:-}"
if [ -z "$SALIDA" ]; then SALIDA="$(mktemp -d -t gc-fase3-XXXXXX)"; else mkdir -p "$SALIDA"; fi
TMP=""
CUENTAS_CREADAS=0 # 1 una vez que se tocó alguna cuenta: la limpieza final solo entonces actúa

# retirar_y_desactivar: sin TOTP y sin acceso. Se corre en un subshell desde la limpieza; cada paso
# se intenta aunque otro falle, y el resultado global es el de todos.
retirar_y_desactivar() {
  local p rc=0
  for p in "${PERSONAS[@]}"; do
    [ -n "${ID[$p]}" ] || continue
    bash "$AQUI/retirar-totp.sh" --correo "${CORREO[$p]}" --confirmar || { echo "ERROR: no se pudo retirar el TOTP de ${CORREO[$p]}." >&2; rc=1; }
  done
  for p in "${PERSONAS[@]}"; do
    [ -n "${ID[$p]}" ] || continue
    ( llamar "${API_ADMIN}/accounts:update" < <(jq -n --arg id "${ID[$p]}" '{localId: $id, disableUser: true}'); [ "$CODIGO" = 200 ] ) \
      || { echo "ERROR: no se pudo inhabilitar la cuenta de ${CORREO[$p]}." >&2; rc=1; }
    printf 'UPDATE usuario SET activo = false WHERE sub_idp = :'"'"'sub'"'"';\n' > "$TMP/desactivar.sql"
    sql_remoto "$TMP/desactivar.sql" "sub=${ID[$p]}" || { echo "ERROR: no se pudo desactivar a ${CORREO[$p]}." >&2; rc=1; }
  done
  return "$rc"
}

limpieza() {
  local rc=$?
  trap '' INT TERM HUP # la limpieza no se interrumpe
  trap - EXIT
  set +e
  if [ "$CUENTAS_CREADAS" = 1 ]; then
    echo; echo "== Retiro del TOTP y desactivación de las personas de prueba"
    if ! ( retirar_y_desactivar ); then
      echo "ERROR: la limpieza quedó incompleta; revise las cuentas prueba-fase3-*@gobernanza-contable.invalid." >&2
      [ "$rc" -ne 0 ] || rc=1
    fi
  fi
  [ -z "$TMP" ] || rm -rf "$TMP"
  unset CLAVE TOKEN_ACCESO FASE3_CLAVE_ANA FASE3_CLAVE_BRUNO FASE3_CLAVE_CARLA FASE3_CLAVE_DIEGO
  if [ -n "${SALIDA:-}" ] && [ -d "$SALIDA" ]; then
    # error-context.md guarda la página al fallar una prueba (puede llevar la clave TOTP de «Cuenta»).
    find "$SALIDA" -type f -name 'error-context.md' -print -delete
  fi
  echo; echo "Salida de Playwright: $SALIDA"
  exit "$rc"
}
trap limpieza EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# asegurar_cuenta PERSONA: crea o reutiliza la cuenta con una contraseña NUEVA (rotada en cada corrida),
# con el correo verificado. Deja la contraseña en CLAVE[p] y el localId en ID[p]. Nunca imprime la clave.
asegurar_cuenta() {
  local p="$1" correo="${CORREO[$1]}" clave id
  clave="Aa1$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32)"
  [ "${#clave}" -ge 12 ] || fallo "No se pudo generar la contraseña."
  llamar "${API_ADMIN}/accounts:lookup" < <(jq -n --arg correo "$correo" '{email: [$correo]}')
  [ "$CODIGO" = 200 ] || fallo "accounts:lookup devolvió $CODIGO: $(mensaje_error)"
  id="$(jq -r '.localId // empty' "$TMP/respuesta.json")"
  CUENTAS_CREADAS=1
  if [ -z "$id" ]; then
    llamar "${API_ADMIN}/accounts" < <(CLAVE_NUEVA="$clave" jq -n --arg correo "$correo" --arg nombre "${NOMBRE[$p]}" \
      '{email: $correo, password: env.CLAVE_NUEVA, emailVerified: true, displayName: $nombre}')
    [ "$CODIGO" = 200 ] || fallo "Crear la cuenta devolvió $CODIGO: $(mensaje_error)"
    id="$(jq -r '.localId // empty' "$TMP/respuesta.json")"
    echo "Cuenta creada: $correo"
  else
    llamar "${API_ADMIN}/accounts:update" < <(CLAVE_NUEVA="$clave" jq -n --arg id "$id" \
      '{localId: $id, password: env.CLAVE_NUEVA, emailVerified: true, disableUser: false}')
    [ "$CODIGO" = 200 ] || fallo "Fijar la contraseña devolvió $CODIGO: $(mensaje_error)"
    echo "Cuenta existente: contraseña rotada: $correo"
  fi
  [[ "$id" =~ ^[A-Za-z0-9]{20,40}$ ]] || fallo "La API devolvió un localId inesperado."
  CLAVE[$p]="$clave"
  ID[$p]="$id"
}

# =============================================================================================
info "Comprobaciones previas"
comprobar_proyecto
iniciar_credenciales
( cd "$RAIZ/apps/web" && pnpm exec playwright --version >/dev/null ) \
  || fallo "Playwright no está disponible: instale las dependencias con «pnpm install --frozen-lockfile»."

info "Cuentas de las cuatro personas"
for p in "${PERSONAS[@]}"; do asegurar_cuenta "$p"; done

info "Sin TOTP al empezar (una corrida interrumpida pudo dejar uno)"
for p in "${PERSONAS[@]}"; do bash "$AQUI/retirar-totp.sh" --correo "${CORREO[$p]}" --confirmar; done

info "Empresa $NIT sin matriz y personas invitadas (por IAP)"
sql_remoto "$RAIZ/db/admin/alta_empresa.sql" "razon_b64=$(b64 "$RAZON")" "nit=$NIT" "matriz_b64=$(b64 '[]')"
for p in "${PERSONAS[@]}"; do
  roles="$ROLES_SIN"
  [ "$p" != ana ] || roles="$ROLES_ANA"
  # reactivar=si: son personas de esta prueba y la limpieza de una corrida anterior las dio de baja.
  sql_remoto "$RAIZ/db/admin/invitar_persona.sql" \
    "sub=${ID[$p]}" "nombre_b64=$(b64 "${NOMBRE[$p]}")" "nit=$NIT" "roles_b64=$(b64 "$roles")" "reactivar=si"
done

info "Playwright contra $URL_WEB"
# Las contraseñas pasan por el entorno del subshell (no por argv ni por archivos).
(
  cd "$RAIZ/apps/web"
  export E2E_STAGING=1 E2E_SALIDA="$SALIDA" FASE3_URL="$URL_WEB" FASE3_EMPRESA="$RAZON"
  FASE3_CORREO_ANA="${CORREO[ana]}" FASE3_CORREO_BRUNO="${CORREO[bruno]}"
  FASE3_CORREO_CARLA="${CORREO[carla]}" FASE3_CORREO_DIEGO="${CORREO[diego]}"
  FASE3_CLAVE_ANA="${CLAVE[ana]}" FASE3_CLAVE_BRUNO="${CLAVE[bruno]}"
  FASE3_CLAVE_CARLA="${CLAVE[carla]}" FASE3_CLAVE_DIEGO="${CLAVE[diego]}"
  export FASE3_CORREO_ANA FASE3_CORREO_BRUNO FASE3_CORREO_CARLA FASE3_CORREO_DIEGO
  export FASE3_CLAVE_ANA FASE3_CLAVE_BRUNO FASE3_CLAVE_CARLA FASE3_CLAVE_DIEGO
  pnpm exec playwright test
)

info "Listo"
echo "El recorrido del criterio de salida de la fase 3 pasó en staging. (El retiro del TOTP sigue a continuación.)"
