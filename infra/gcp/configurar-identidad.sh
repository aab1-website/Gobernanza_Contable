#!/usr/bin/env bash
# Gobernanza Contable — configura lo de Identity Platform que Terraform no cubre (fase 1, bloque 6).
#
# 1. Política de contraseñas (mínimo 12 caracteres, con mayúscula, minúscula y número, aplicada
#    con ENFORCE) y protección contra la enumeración de correos, con PATCH a la API de
#    administración de Identity Toolkit (updateMask acotado: no toca nada más de la configuración).
# 2. Con --google RUTA: carga el cliente OAuth web de Google (client_id y client_secret del JSON
#    que descarga la consola) como proveedor `google.com`, creándolo o actualizándolo. El secreto
#    no pasa por Terraform (no queda en el estado), no se muestra y no viaja como argumento: jq lo
#    lee del archivo y se envía por la entrada estándar de curl.
# 3. Con --borrar-json (solo junto a --google): destruye el JSON del cliente OAuth después de
#    cargarlo con éxito (shred -u, o rm si no hay shred).
# 4. Comprobación final por GET, mostrando solo campos no secretos.
#
# Idempotente: repetirlo deja el mismo estado. Requiere que Terraform ya haya creado la
# configuración de Identity Platform (infra/terraform/base/identidad_personas.tf); si no, el GET
# devuelve 404 y el guion se detiene. Pasa siempre --project y no cambia la configuración de gcloud.
# El token de acceso viaja en un archivo temporal 600 (curl --config), nunca en argv ni en la salida.
#
# Uso:   bash infra/gcp/configurar-identidad.sh [--google RUTA_JSON [--borrar-json]]
# Variables: GC_PROYECTO (gobernanza-contable) y GC_NUMERO (1062033118366). Nombres propios,
# para que un PROJECT_ID exportado en la sesión no lo dirija a otro proyecto.
set -euo pipefail

GC_PROYECTO="${GC_PROYECTO:-gobernanza-contable}"
GC_NUMERO="${GC_NUMERO:-1062033118366}"
API="https://identitytoolkit.googleapis.com/admin/v2/projects/${GC_PROYECTO}"

info() { printf '\n== %s\n' "$*"; }
fallo() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

GOOGLE_JSON=""
BORRAR_JSON=0
while [ $# -gt 0 ]; do
  case "$1" in
    --google)
      [ $# -ge 2 ] || fallo "--google necesita la ruta del JSON del cliente OAuth."
      GOOGLE_JSON="$2"
      shift 2
      ;;
    --borrar-json) BORRAR_JSON=1; shift ;;
    -h | --help) sed -n '2,22p' "$0"; exit 0 ;;
    *) fallo "Argumento desconocido: $1" ;;
  esac
done
[ "$BORRAR_JSON" = 0 ] || [ -n "$GOOGLE_JSON" ] || fallo "--borrar-json solo se admite junto a --google."
command -v jq >/dev/null || fallo "No se encontró jq."
command -v curl >/dev/null || fallo "No se encontró curl."
command -v gcloud >/dev/null || fallo "No se encontró gcloud."
if [ -n "$GOOGLE_JSON" ]; then
  [ -f "$GOOGLE_JSON" ] || fallo "No existe el archivo $GOOGLE_JSON."
  # Solo se comprueba que existan los dos campos; sus valores no se muestran.
  jq -e '(.web.client_id | type == "string" and length > 0) and (.web.client_secret | type == "string" and length > 0)' \
    "$GOOGLE_JSON" >/dev/null 2>&1 \
    || fallo "El JSON no es un cliente OAuth «Aplicación web» (faltan web.client_id o web.client_secret)."
fi

numero="$(gcloud projects describe "$GC_PROYECTO" --format='value(projectNumber)')"
[ "$numero" = "$GC_NUMERO" ] || fallo "El proyecto $GC_PROYECTO tiene el número '$numero', no $GC_NUMERO."

# Archivos temporales: configuración de curl con el token (600) y cuerpo de la respuesta.
TMP="$(mktemp -d)"
chmod 700 "$TMP"
trap 'rm -rf "$TMP"' EXIT
(
  umask 077
  # `gcloud auth print-access-token` no altera la configuración activa de gcloud.
  printf 'header = "Authorization: Bearer %s"\nheader = "x-goog-user-project: %s"\n' \
    "$(gcloud auth print-access-token)" "$GC_PROYECTO" > "$TMP/curl.cfg"
)
chmod 600 "$TMP/curl.cfg"

# llamar MÉTODO URL: el cuerpo, si existe, llega por la entrada estándar. Deja la respuesta en
# $TMP/respuesta.json y devuelve el código HTTP en $CODIGO.
llamar() {
  local metodo="$1" url="$2" cuerpo=()
  if [ ! -t 0 ] && [ "$metodo" != GET ]; then
    cuerpo=(--header 'Content-Type: application/json' --data-binary @-)
  fi
  CODIGO="$(curl --silent --show-error --config "$TMP/curl.cfg" --request "$metodo" \
    --output "$TMP/respuesta.json" --write-out '%{http_code}' "${cuerpo[@]}" "$url")" \
    || fallo "No se pudo contactar con la API de Identity Toolkit."
}
# Mensaje de error de Google (no contiene secretos) sin el cuerpo completo.
mensaje_error() { jq -r '.error.message // "sin detalle"' "$TMP/respuesta.json" 2>/dev/null || echo "sin detalle"; }

info "Comprobando que Identity Platform está inicializado (lo hace Terraform)"
llamar GET "$API/config" < /dev/null
case "$CODIGO" in
  200) ;;
  404) fallo "Identity Platform no está inicializado: aplique primero infra/terraform/base (identidad_personas.tf)." ;;
  *) fallo "GET config devolvió $CODIGO: $(mensaje_error)" ;;
esac

info "Política de contraseñas y protección contra la enumeración de correos"
llamar PATCH "$API/config?updateMask=passwordPolicyConfig,emailPrivacyConfig" <<'JSON'
{
  "passwordPolicyConfig": {
    "passwordPolicyEnforcementState": "ENFORCE",
    "passwordPolicyVersions": [
      {
        "customStrengthOptions": {
          "minPasswordLength": 12,
          "containsLowercaseCharacter": true,
          "containsUppercaseCharacter": true,
          "containsNumericCharacter": true
        }
      }
    ]
  },
  "emailPrivacyConfig": { "enableImprovedEmailPrivacy": true }
}
JSON
[ "$CODIGO" = 200 ] || fallo "PATCH config devolvió $CODIGO: $(mensaje_error)"
echo "Aplicada."

if [ -n "$GOOGLE_JSON" ]; then
  info "Proveedor google.com (el secreto del cliente no se muestra)"
  # Existe o no: GET decide entre actualizar (PATCH) y crear (POST).
  llamar GET "$API/defaultSupportedIdpConfigs/google.com" < /dev/null
  case "$CODIGO" in
    200) metodo=PATCH; url="$API/defaultSupportedIdpConfigs/google.com?updateMask=clientId,clientSecret,enabled" ;;
    404) metodo=POST; url="$API/defaultSupportedIdpConfigs?idpId=google.com" ;;
    *) fallo "GET google.com devolvió $CODIGO: $(mensaje_error)" ;;
  esac
  # jq lee los valores del archivo (no del argv) y curl recibe el cuerpo por la entrada estándar.
  # La sustitución de procesos (y no una tubería) deja `llamar` en el shell principal, para que
  # conserve $CODIGO; el secreto no toca el disco.
  llamar "$metodo" "$url" < <(jq '{enabled: true, clientId: .web.client_id, clientSecret: .web.client_secret}' "$GOOGLE_JSON")
  [ "$CODIGO" = 200 ] || fallo "$metodo google.com devolvió $CODIGO: $(mensaje_error)"
  echo "Proveedor google.com cargado ($metodo)."
  if [ "$BORRAR_JSON" = 1 ]; then
    if command -v shred >/dev/null; then shred -u "$GOOGLE_JSON"; else rm -f "$GOOGLE_JSON"; fi
    echo "JSON del cliente OAuth destruido."
  else
    echo "AVISO: el JSON del cliente OAuth sigue en $GOOGLE_JSON; bórrelo (o use --borrar-json)."
  fi
fi

info "Comprobación (solo campos no secretos)"
llamar GET "$API/config" < /dev/null
[ "$CODIGO" = 200 ] || fallo "GET config devolvió $CODIGO: $(mensaje_error)"
jq '{
  contrasena: .passwordPolicyConfig,
  enumeracionDeCorreos: .emailPrivacyConfig,
  correoHabilitado: .signIn.email.enabled,
  altaDesdeElCliente: (if .client.permissions.disabledUserSignup then "desactivada" else "ACTIVA" end),
  mfa: .mfa.state,
  dominiosAutorizados: .authorizedDomains
}' "$TMP/respuesta.json"
llamar GET "$API/defaultSupportedIdpConfigs/google.com" < /dev/null
case "$CODIGO" in
  200) jq '{proveedor: "google.com", habilitado: .enabled}' "$TMP/respuesta.json" ;;
  404) echo '{"proveedor": "google.com", "habilitado": "no configurado"}' ;;
  *) fallo "GET google.com devolvió $CODIGO: $(mensaje_error)" ;;
esac
info "Listo"
