#!/usr/bin/env bash
# Gobernanza Contable — configura lo de Identity Platform que Terraform no cubre (fase 1, bloque 6).
#
# 1. Política de contraseñas (mínimo 12 caracteres, con mayúscula, minúscula y número, aplicada
#    con ENFORCE) y protección contra la enumeración de correos, con PATCH a la API de
#    administración de Identity Toolkit (updateMask acotado: no toca nada más de la configuración).
# 2. Con --google RUTA: carga el cliente OAuth web de Google (client_id y client_secret del JSON
#    que descarga la consola) como proveedor `google.com`, creándolo o actualizándolo. El secreto
#    no pasa por Terraform (no queda en el estado), no se muestra, no viaja como argumento y no se
#    copia a otro archivo: jq lo lee del JSON y lo entrega a curl por una tubería (sustitución de
#    procesos). Las respuestas de la API (que pueden traer clientSecret o claves de hash) no se
#    guardan: se filtran con jq a campos no secretos antes de escribir nada.
# 3. Tras cargarlo CON ÉXITO, el JSON del cliente OAuth se destruye (shred -u, o rm si no hay
#    shred), salvo que se pida --conservar-json. Ojo: en SSD, ext4 con journal o sistemas de archivos
#    con copia al escribir, shred NO garantiza que los bloques se sobrescriban; la protección real es
#    rotar el secreto del cliente en la consola si el archivo se copió o se sincronizó a otro lado.
# 4. Comprobación final por GET, mostrando solo campos no secretos.
#
# Idempotente: repetirlo deja el mismo estado. Requiere que Terraform ya haya creado la
# configuración de Identity Platform (infra/terraform/base/identidad_personas.tf); si no, el GET
# devuelve 404 y el guion se detiene. Pasa siempre --project y no cambia la configuración de gcloud.
# El token de acceso viaja en un archivo temporal 600 (curl --config), nunca en argv ni en la salida.
#
# Uso:   bash infra/gcp/configurar-identidad.sh [--google RUTA_JSON [--conservar-json]]
# Variables: GC_PROYECTO (gobernanza-contable) y GC_NUMERO (1062033118366). Nombres propios,
# para que un PROJECT_ID exportado en la sesión no lo dirija a otro proyecto.
set -euo pipefail
umask 077

GC_PROYECTO="${GC_PROYECTO:-gobernanza-contable}"
GC_NUMERO="${GC_NUMERO:-1062033118366}"
API="https://identitytoolkit.googleapis.com/admin/v2/projects/${GC_PROYECTO}"

# Campos que se conservan de cada respuesta: lo demás (hashConfig, clientSecret…) se descarta.
FILTRO_CONFIG='{error, passwordPolicyConfig, emailPrivacyConfig,
  signIn: {email: {enabled: .signIn.email.enabled}},
  client: {permissions: .client.permissions}, mfa: {state: .mfa.state}, authorizedDomains}'
FILTRO_IDP='{error, name, enabled}'

info() { printf '\n== %s\n' "$*"; }
fallo() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

GOOGLE_JSON=""
CONSERVAR_JSON=0
while [ $# -gt 0 ]; do
  case "$1" in
    --google)
      [ $# -ge 2 ] || fallo "--google necesita la ruta del JSON del cliente OAuth."
      GOOGLE_JSON="$2"
      shift 2
      ;;
    --conservar-json) CONSERVAR_JSON=1; shift ;;
    -h | --help) sed -n '2,25p' "$0"; exit 0 ;;
    *) fallo "Argumento desconocido: $1" ;;
  esac
done
[ "$CONSERVAR_JSON" = 0 ] || [ -n "$GOOGLE_JSON" ] || fallo "--conservar-json solo se admite junto a --google."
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

# Archivos temporales: configuración de curl con el token (600) y la última respuesta ya filtrada.
TMP="$(mktemp -d)"
chmod 700 "$TMP"
trap 'rm -rf "$TMP"' EXIT
(
  # `gcloud auth print-access-token` no altera la configuración activa de gcloud.
  printf 'header = "Authorization: Bearer %s"\nheader = "x-goog-user-project: %s"\n' \
    "$(gcloud auth print-access-token)" "$GC_PROYECTO" > "$TMP/curl.cfg"
)
chmod 600 "$TMP/curl.cfg"

# llamar MÉTODO URL FILTRO_JQ: el cuerpo, si existe, llega por la entrada estándar. La respuesta
# completa solo vive en una variable; a $TMP/respuesta.json va únicamente lo que deja el filtro.
# Deja el código HTTP en $CODIGO.
llamar() {
  local metodo="$1" url="$2" filtro="$3" cuerpo=() salida
  if [ ! -t 0 ] && [ "$metodo" != GET ]; then
    cuerpo=(--header 'Content-Type: application/json' --data-binary @-)
  fi
  salida="$(curl --silent --show-error --config "$TMP/curl.cfg" --request "$metodo" \
    --write-out $'\n%{http_code}' "${cuerpo[@]}" "$url")" \
    || fallo "No se pudo contactar con la API de Identity Toolkit."
  CODIGO="${salida##*$'\n'}"
  printf '%s' "${salida%$'\n'*}" | jq "$filtro" > "$TMP/respuesta.json" 2>/dev/null \
    || echo '{}' > "$TMP/respuesta.json"
}
# Mensaje de error de Google (no contiene secretos) sin el cuerpo completo.
mensaje_error() { jq -r '.error.message // "sin detalle"' "$TMP/respuesta.json" 2>/dev/null || echo "sin detalle"; }

info "Comprobando que Identity Platform está inicializado (lo hace Terraform)"
llamar GET "$API/config" "$FILTRO_CONFIG" < /dev/null
case "$CODIGO" in
  200) ;;
  404) fallo "Identity Platform no está inicializado: aplique primero infra/terraform/base (identidad_personas.tf)." ;;
  *) fallo "GET config devolvió $CODIGO: $(mensaje_error)" ;;
esac

info "Política de contraseñas y protección contra la enumeración de correos"
llamar PATCH "$API/config?updateMask=passwordPolicyConfig,emailPrivacyConfig" "$FILTRO_CONFIG" <<'JSON'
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
  llamar GET "$API/defaultSupportedIdpConfigs/google.com" "$FILTRO_IDP" < /dev/null
  case "$CODIGO" in
    200) metodo=PATCH; url="$API/defaultSupportedIdpConfigs/google.com?updateMask=clientId,clientSecret,enabled" ;;
    404) metodo=POST; url="$API/defaultSupportedIdpConfigs?idpId=google.com" ;;
    *) fallo "GET google.com devolvió $CODIGO: $(mensaje_error)" ;;
  esac
  # La sustitución de procesos (y no una tubería) deja `llamar` en el shell principal, para que
  # conserve $CODIGO; el secreto pasa por la tubería hacia curl y no se escribe en ningún archivo.
  llamar "$metodo" "$url" "$FILTRO_IDP" < <(jq '{enabled: true, clientId: .web.client_id, clientSecret: .web.client_secret}' "$GOOGLE_JSON")
  [ "$CODIGO" = 200 ] || fallo "$metodo google.com devolvió $CODIGO: $(mensaje_error)"
  echo "Proveedor google.com cargado ($metodo)."
  if [ "$CONSERVAR_JSON" = 1 ]; then
    echo "AVISO: el JSON del cliente OAuth sigue en $GOOGLE_JSON (--conservar-json); bórrelo cuando deje de hacerlo falta."
  else
    if command -v shred >/dev/null; then shred -u "$GOOGLE_JSON"; else rm -f "$GOOGLE_JSON"; fi
    echo "JSON del cliente OAuth destruido (en SSD o ext4 no es garantía: si el archivo se copió, rote el secreto del cliente)."
  fi
fi

info "Comprobación (solo campos no secretos)"
llamar GET "$API/config" "$FILTRO_CONFIG" < /dev/null
[ "$CODIGO" = 200 ] || fallo "GET config devolvió $CODIGO: $(mensaje_error)"
jq '{
  contrasena: .passwordPolicyConfig,
  enumeracionDeCorreos: .emailPrivacyConfig,
  correoHabilitado: .signIn.email.enabled,
  altaDesdeElCliente: (if .client.permissions.disabledUserSignup then "desactivada" else "ACTIVA" end),
  mfa: .mfa.state,
  dominiosAutorizados: .authorizedDomains
}' "$TMP/respuesta.json"
llamar GET "$API/defaultSupportedIdpConfigs/google.com" "$FILTRO_IDP" < /dev/null
case "$CODIGO" in
  200) jq '{proveedor: "google.com", habilitado: .enabled}' "$TMP/respuesta.json" ;;
  404) echo '{"proveedor": "google.com", "habilitado": "no configurado"}' ;;
  *) fallo "GET google.com devolvió $CODIGO: $(mensaje_error)" ;;
esac
info "Listo"
