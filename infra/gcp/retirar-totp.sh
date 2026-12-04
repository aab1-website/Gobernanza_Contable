#!/usr/bin/env bash
# Gobernanza Contable — retira el segundo factor (TOTP) de una persona que perdió su dispositivo
# (bloque 24). Tras retirarlo, la persona vuelve a «Cuenta» y enrola un TOTP nuevo.
#
# Sin --confirmar solo CONSULTA (lookup) y muestra cuántos factores tiene la cuenta; no escribe
# nada. Con --confirmar, sustituye el segundo factor de la cuenta por ninguno y comprueba el
# resultado con una segunda consulta. Es una acción administrativa sobre una persona real: la corre
# Claude con el botón de Andrés, tras verificar por otro canal la identidad de quien lo pide.
#
# Uso:   bash infra/gcp/retirar-totp.sh --correo ana@empresa.bo [--confirmar]
# Variables: GC_PROYECTO y GC_NUMERO (ver lib-alta.sh).
#
# Endpoints de Identity Toolkit (descubrimiento REST oficial v1, consultado el 2026-12-03,
# https://identitytoolkit.googleapis.com/$discovery/rest?version=v1):
#   POST v1/projects/{id}/accounts:lookup  {email: [correo]} -> users[].localId y users[].mfaInfo[]
#   POST v1/projects/{id}/accounts:update  {localId, mfa: {}, validSince: <segundos actuales>}
#     SetAccountInfoRequest.mfa: «This will overwrite any previous multi-factor related
#     information on the account. Specifying this field requires a Google OAuth 2.0 credential»;
#     localId: «Specifying this field requires a Google OAuth 2.0 credential».
#     validSince (int64, segundos): «minimum timestamp in seconds for an ID token to be considered
#     valid»; con la hora actual revoca los tokens de refresco de la persona.
#   Confirmado en código oficial: firebase-admin-node, src/auth/auth-api-request.ts:1527-1529 envía
#   `mfa = {}` para quitar todos los segundos factores. El guion además lo comprueba con una
#   segunda consulta y falla si queda algún TOTP.
# Si el dispositivo fue ROBADO (no solo perdido), antes de que la persona reinscriba el TOTP se
# fuerza también el cambio de contraseña (p. ej. invitar-persona.sh --reenviar-correo), porque quien
# tenga el dispositivo podría conocer la contraseña.
# No usa accounts/mfaEnrollment:withdraw de la v2: ese método es del propio usuario con su idToken.
#
# Ningún secreto en argv ni en la salida: el token viaja a curl por `--config <(…)` y de las
# respuestas solo se conservan campos no secretos. No se admite xtrace.
set -euo pipefail
[[ $- == *x* ]] && { echo "No se admite xtrace (expondría secretos)." >&2; exit 2; }
unset BASH_XTRACEFD
umask 077

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=infra/gcp/lib-alta.sh
source "$AQUI/lib-alta.sh"

CORREO="" CONFIRMAR=0
while [ $# -gt 0 ]; do
  case "$1" in
    --correo) necesita_valor $# "$1"; CORREO="$2"; shift 2 ;;
    --confirmar) CONFIRMAR=1; shift ;;
    *) fallo "Opción desconocida: $1" ;;
  esac
done
[ -n "$CORREO" ] || fallo "Falta --correo."
requerir_comandos jq curl gcloud
validar_correo "$CORREO"

comprobar_proyecto
TMP=""
trap '[ -z "$TMP" ] || rm -rf "$TMP"' EXIT
iniciar_credenciales

# consultar URL FILTRO_JQ < cuerpo.json: POST con las credenciales de administrador. La respuesta
# completa solo vive en una variable; a $TMP/respuesta.json va lo que deja el filtro. Deja el
# código HTTP en $CODIGO. (No usa `llamar` de lib-alta.sh porque ese filtro descarta mfaInfo.)
consultar() {
  local salida
  salida="$(curl --silent --show-error \
    --config <(printf 'header = "Authorization: Bearer %s"\nheader = "x-goog-user-project: %s"\n' "$TOKEN_ACCESO" "$GC_PROYECTO") \
    --request POST --header 'Content-Type: application/json' --data-binary @- \
    --write-out $'\n%{http_code}' "$1")" \
    || fallo "No se pudo contactar con la API de Identity Toolkit."
  CODIGO="${salida##*$'\n'}"
  printf '%s' "${salida%$'\n'*}" | jq "$2" > "$TMP/respuesta.json" 2>/dev/null \
    || echo '{}' > "$TMP/respuesta.json"
}

# Solo localId y los tipos de segundo factor (sin teléfonos ni nombres).
FILTRO='{error, localId: (.users[0].localId // null),
  factores: [(.users[0].mfaInfo // [])[] | (if .totpInfo then "totp" elif .phoneInfo then "telefono" else "otro" end)]}'

buscar() {
  consultar "${API_ADMIN}/accounts:lookup" "$FILTRO" < <(jq -n --arg correo "$CORREO" '{email: [$correo]}')
  [ "$CODIGO" = 200 ] || fallo "accounts:lookup devolvió $CODIGO: $(mensaje_error)"
  LOCAL_ID="$(jq -r '.localId // empty' "$TMP/respuesta.json")"
  [ -n "$LOCAL_ID" ] || fallo "No existe una cuenta con ese correo en Identity Platform."
  [[ "$LOCAL_ID" =~ ^[A-Za-z0-9]{20,40}$ ]] || fallo "La API devolvió un localId inesperado."
  N_TOTP="$(jq '[(.factores // [])[] | select(. == "totp")] | length' "$TMP/respuesta.json")"
  N_OTROS="$(jq '[(.factores // [])[] | select(. != "totp")] | length' "$TMP/respuesta.json")"
}

info "Cuenta de $CORREO"
buscar
echo "Segundos factores: TOTP=$N_TOTP, otros=$N_OTROS."
[ "$N_OTROS" = 0 ] || fallo "La cuenta tiene un segundo factor que no es TOTP; este guion no lo retira."
if [ "$N_TOTP" = 0 ]; then
  echo "No hay TOTP que retirar."
  exit 0
fi
if [ "$CONFIRMAR" = 0 ]; then
  echo "Consulta solamente. Repita con --confirmar para retirar el TOTP."
  exit 0
fi

info "Retirando el TOTP"
consultar "${API_ADMIN}/accounts:update" '{error}' < <(jq -n --arg id "$LOCAL_ID" --arg ahora "$(date +%s)" '{localId: $id, mfa: {}, validSince: ($ahora | tostring)}')
[ "$CODIGO" = 200 ] || fallo "accounts:update devolvió $CODIGO: $(mensaje_error)"

buscar
[ "$N_TOTP" = 0 ] || fallo "La actualización respondió 200 pero la cuenta aún tiene $N_TOTP TOTP: verifique el cuerpo de accounts:update."
info "Listo"
echo "TOTP retirado de $CORREO. La persona debe enrolar uno nuevo en «Cuenta» al volver a ingresar."
