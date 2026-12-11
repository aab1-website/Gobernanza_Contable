#!/usr/bin/env bash
# Gobernanza Contable — prueba de un flujo de punta a punta en staging (bloque 14, D2 opción a).
#
# Corre UN flujo («Compras a pago») por la API privada de Cloud Run, con tres personas de prueba
# NUEVAS (solicitante, aprobador y pagador), distintas de la del CI: si la persona del CI tuviera TOTP,
# `signInWithPassword` dejaría de devolver el token y rompería el job `prueba-identidad`.
#
#  1. Alta de la «Empresa de prueba de flujos» (NIT PRUEBA-0000002) con la matriz de prueba, por
#     alta-empresa.sh, y de las tres personas con db/admin/invitar_persona.sql (por IAP).
#  2. Contraseñas generadas en memoria (se rotan en cada corrida) y nunca impresas ni guardadas.
#  3. TOTP del aprobador enrolado durante la corrida: el secreto solo vive en una variable y los
#     códigos se calculan con Node (RFC 6238); no se muestra ni se escribe en archivos.
#  4. El flujo: el solicitante inicia la instancia y ejecuta los pasos manuales; el aprobador decide
#     (con segundo factor) cuando hay una decisión pendiente; el pagador (rol «Tesorería», sin TOTP)
#     ejecuta el paso de pago, porque quien solicita o aprueba no puede pagar (bloque 18). Cada llamada lleva el token IAM de
#     Cloud Run en `X-Serverless-Authorization` y el de la persona en `Authorization`.
#  5. Al terminar (también si falla) retira el TOTP del aprobador.
#
# ESTADO: las rutas de ejecución las implementa el bloque 12 y, al escribir este guion, todavía no
# existen. Está escrito contra el contrato del plan (sección del bloque 12); las rutas, los cuerpos y
# los nombres de campo están en la sección «Contrato del bloque 12» de abajo para ajustarlos en un
# solo lugar. NO SE PROBÓ DE PUNTA A PUNTA.
#
# Endpoints de Identity Toolkit (referencia REST oficial, consultada el 2026-12-02), todos verificados:
#   POST v1/accounts:signInWithPassword (clave de API en la cabecera X-Goog-Api-Key)
#   POST v2/accounts/mfaEnrollment:start    {idToken, totpEnrollmentInfo: {}}
#   POST v2/accounts/mfaEnrollment:finalize {idToken, displayName, totpVerificationInfo: {sessionInfo, verificationCode}}
#   POST v2/accounts/mfaSignIn:finalize     {mfaPendingCredential, mfaEnrollmentId, totpVerificationInfo: {verificationCode}}
#   POST v2/accounts/mfaEnrollment:withdraw {idToken, mfaEnrollmentId}
#   POST v1/projects/{id}/accounts:lookup, accounts, accounts:update y accounts:delete (los tres
#     primeros ya los usa crear-usuario-prueba.sh; accounts:delete figura en la referencia).
# POR VERIFICAR con una corrida real: que `mfaSignIn:finalize` con TOTP no requiera un `:start`
# previo (la referencia solo documenta `mfaSignIn:start` para SMS), y la reclamación
# `firebase.sign_in_second_factor` del token resultante.
#
# Token de Cloud Run: `gcloud auth print-identity-token` con la cuenta activa (que debe tener
# roles/run.invoker). Si esa cuenta no puede, GC_IMPERSONAR=<cuenta de servicio> usa
# `--impersonate-service-account` con la audiencia del servicio. POR VERIFICAR cuál de las dos
# acepta el servicio.
#
# Uso:   bash infra/gcp/probar-flujos-staging.sh [--limpiar]
#   --limpiar: si el aprobador quedó con un TOTP de una corrida interrumpida (no se puede recuperar
#   su secreto), borra su cuenta, la desactiva en la base y la recrea.
# Variables: GC_PROYECTO, GC_NUMERO, GC_VM, GC_ZONA, GC_REGION, GC_SERVICIO (api), GC_IMPERSONAR.
set -euo pipefail
[[ $- == *x* ]] && { echo "No se admite xtrace (expondría secretos)." >&2; exit 2; }
unset BASH_XTRACEFD
umask 077

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=infra/gcp/lib-alta.sh
source "$AQUI/lib-alta.sh"

GC_SERVICIO="${GC_SERVICIO:-api}"
REFERER_WEB="https://gobernanza-contable.web.app/"
NIT_PRUEBA="PRUEBA-0000002"
RAZON_PRUEBA="Empresa de prueba de flujos"
CORREO_SOLICITANTE="prueba-flujos-solicitante@gobernanza-contable.invalid"
CORREO_APROBADOR="prueba-flujos-aprobador@gobernanza-contable.invalid"
CORREO_PAGADOR="prueba-flujos-pagador@gobernanza-contable.invalid"
ROLES_SOLICITANTE='["Solicitante","Compras","Almacén","Contabilidad","Tesorería"]'
ROLES_APROBADOR='["Gerente financiero"]'
ROLES_PAGADOR='["Tesorería"]'
ROL_PAGO="Tesorería" # rol de los pasos de pago: los ejecuta el pagador

# ---------------------------------------------------------------------------------------------
# Contrato del bloque 12 (POR VERIFICAR cuando exista la implementación). Todo lo que dependa de
# rutas, cuerpos o nombres de campo está aquí.
# ---------------------------------------------------------------------------------------------
RUTA_EMPRESAS="/v1/empresas"                       # GET -> [{id, nit, razonSocial}]
RUTA_FLUJOS="/v1/flujos"                           # GET -> [{id, nombre, …}]
RUTA_INSTANCIAS="/v1/instancias"                   # POST -> 201 {id, codigo, estado, pasoActual, pendiente}
RUTA_INSTANCIA="/v1/instancias/%s"                 # GET -> {estado, pasoActual, pendiente: null | {tipo, rolExigido, …}}
RUTA_ACCIONES="/v1/instancias/%s/acciones"         # POST (paso manual) -> 201; GET -> [{secuencia, huellaPrevia, huella, …}]
RUTA_DECISIONES="/v1/instancias/%s/decisiones"     # POST {aprobar, fundamento} -> 201
CABECERA_IDEMPOTENCIA="Idempotency-Key"
FLUJO_NOMBRE="Compras a pago"
IMPORTE=18500                                      # Bs; con la matriz de prueba decide el «Gerente financiero»
MAX_PASOS=25                                       # tope de vueltas del ciclo, contra un flujo que no avanza
# Nombres de campo (expresiones de jq), estados y tipos. `.pendiente.tipo` (manual|decision) NO está
# en el contrato actual de api/openapi.yaml: lo debe agregar el bloque 12 (POR VERIFICAR).
J_EMPRESA_NIT='.nit'
J_FLUJO_NOMBRE='.nombre'
J_ID='.id // empty'
J_CODIGO='.codigo // "?"'
J_ESTADO='.estado'
J_PASO_ACTUAL='.pasoActual'
J_PENDIENTE_TIPO='.pendiente.tipo // empty'
J_PENDIENTE_ROL='.pendiente.rolExigido // "?"'
J_HUELLA='.huella'
J_HUELLA_PREVIA='.huellaPrevia'
ESTADO_COMPLETADA="completada"
ESTADOS_FALLIDOS=" bloqueada rechazada "
TIPO_MANUAL="manual"
TIPO_DECISION="decision"
# Texto del `detail` (ERE, sin distinguir mayúsculas) esperado en cada 403 (POR VERIFICAR con el
# bloque 12): el solicitante no es el rol exigido o decide su propia operación; el aprobador sin TOTP
# («Se requiere verificación en dos pasos», D2).
# La segregación de funciones ya la cubre la integración del CI; aquí el solicitante no tiene TOTP y
# la API exige el segundo factor antes de evaluar la decisión.
RE_DETALLE_403_SOLICITANTE='dos pasos|segregaci'
RE_DETALLE_403_SIN_TOTP='dos pasos'
RE_DETALLE_403_PAGO='segregaci'

cuerpo_instancia() { # FLUJO_ID
  jq -n --arg flujo "$1" --arg fecha "$(TZ=America/La_Paz date +%F)" --argjson importe "$IMPORTE" '{
    flujoId: $flujo, descripcion: "Prueba de flujos en staging (bloque 14)",
    contraparte: "Proveedor de prueba S.R.L.", importe: $importe, documentoNumero: "PRUEBA-FACT-0001",
    medioPago: "transferencia", conFactura: true, fechaDocumento: $fecha, tipoCompra: "bien",
    contraparteVerificada: true, dentroPresupuesto: true}'
}
cuerpo_paso() { # ejecutarPasoManual: nota y evidencias {tipo, nombre, sha256} (D5)
  jq -n --arg sha "$(printf 'evidencia de prueba' | sha256sum | cut -d' ' -f1)" '{
    nota: "Paso ejecutado por la prueba de flujos",
    evidencias: [{tipo: "documento", nombre: "evidencia-de-prueba.txt", sha256: $sha}]}'
}
cuerpo_decision() { jq -n '{aprobar: true, fundamento: "Aprobada por la prueba de flujos en staging."}'; }

# ---------------------------------------------------------------------------------------------
LIMPIAR=0
while [ $# -gt 0 ]; do
  case "$1" in
    --limpiar) LIMPIAR=1; shift ;;
    *) fallo "Opción desconocida: $1" ;;
  esac
done
requerir_comandos jq curl gcloud openssl node base64 sha256sum
[ -f "$AQUI/matriz-empresa-prueba.json" ] || fallo "Falta infra/gcp/matriz-empresa-prueba.json."

# Estado que la limpieza final necesita.
TMP=""
CLAVE_SOL="" CLAVE_APR="" CLAVE_PAG="" ID_SOL="" ID_APR="" ID_PAG=""
SECRETO_TOTP="" TOTP_PERIODO=30 TOTP_DIGITOS=6 TOTP_ALGORITMO=SHA1 ULTIMO_CTR="" CODIGO_TOTP=""
ENROLADO=0 ID_ENROLAMIENTO=""
RESP="" TOKEN_IAM="" TOKEN_SOL="" TOKEN_APR="" TOKEN_PAG="" TOKEN_APR_SIN_TOTP="" EMPRESA_ID="" CLAVE_API=""

limpieza() {
  local rc=$?
  trap '' INT TERM HUP # la limpieza (retiro del TOTP) no se interrumpe
  trap - EXIT
  set +e
  if [ "$ENROLADO" != 0 ]; then # 1 = enrolado; 2 = posible (se llegó a `finalize` sin confirmación)
    echo; echo "== Retiro del TOTP del aprobador"
    if ( retirar_totp ); then
      echo "TOTP retirado."
    else
      echo "ERROR: no se pudo retirar el TOTP del aprobador. Vuelva a correr el guion con --limpiar." >&2
      [ "$rc" -ne 0 ] || rc=1
    fi
  fi
  [ -z "$TMP" ] || rm -rf "$TMP"
  unset CLAVE_SOL CLAVE_APR CLAVE_PAG SECRETO_TOTP TOKEN_IAM TOKEN_SOL TOKEN_APR TOKEN_PAG TOKEN_APR_SIN_TOTP RESP CLAVE_API TOKEN_ACCESO
  exit "$rc"
}
trap limpieza EXIT
# Una señal termina el guion con el código habitual; así corre la limpieza de EXIT.
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# ---- Identity Platform: llamadas de persona (clave de API, sin credenciales de administrador) ----
# idp_post URL < cuerpo: la respuesta completa queda en $RESP (puede traer tokens: nunca se imprime).
# Lleva `Referer`: la clave de API gc-identidad-web se restringe por dominio (bloque 24) y una llamada
# sin él, como la de este guion, se rechazaría. Es el dominio de la app web, sin secretos.
idp_post() {
  local salida
  salida="$(curl --silent --show-error --max-time 30 --config <(printf 'header = "X-Goog-Api-Key: %s"\n' "$CLAVE_API") --request POST \
    --header 'Content-Type: application/json' --header "Referer: $REFERER_WEB" --data-binary @- --write-out $'\n%{http_code}' "$1")" \
    || fallo "No se pudo contactar con Identity Toolkit."
  CODIGO="${salida##*$'\n'}"
  RESP="${salida%$'\n'*}"
}
idp_error() { jq -r '.error.message // "sin detalle"' <<< "$RESP" 2>/dev/null || echo "sin detalle"; }
dato() { jq -r "$1 // empty" <<< "$RESP"; }

# asegurar_cuenta CORREO NOMBRE VAR_CLAVE VAR_ID: crea o reutiliza la cuenta con una contraseña NUEVA
# (rotada en cada corrida), con el correo verificado (el TOTP lo exige).
asegurar_cuenta() {
  local correo="$1" nombre="$2" clave id
  clave="Aa1$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32)"
  [ "${#clave}" -ge 12 ] || fallo "No se pudo generar la contraseña."
  llamar "${API_ADMIN}/accounts:lookup" < <(jq -n --arg correo "$correo" '{email: [$correo]}')
  [ "$CODIGO" = 200 ] || fallo "accounts:lookup devolvió $CODIGO: $(mensaje_error)"
  id="$(jq -r '.localId // empty' "$TMP/respuesta.json")"
  if [ -n "$id" ] && [ "$LIMPIAR" = 1 ] && [ "$correo" = "$CORREO_APROBADOR" ]; then
    llamar "${API_ADMIN}/accounts:delete" < <(jq -n --arg id "$id" '{localId: $id}')
    [ "$CODIGO" = 200 ] || fallo "accounts:delete devolvió $CODIGO: $(mensaje_error)"
    printf 'UPDATE usuario SET activo = false WHERE sub_idp = :'"'"'sub'"'"';\n' > "$TMP/desactivar.sql"
    sql_remoto "$TMP/desactivar.sql" "sub=$id"
    echo "Cuenta anterior del aprobador borrada y desactivada en la base."
    id=""
  fi
  if [ -z "$id" ]; then
    llamar "${API_ADMIN}/accounts" < <(CLAVE="$clave" jq -n --arg correo "$correo" --arg nombre "$nombre" \
      '{email: $correo, password: env.CLAVE, emailVerified: true, displayName: $nombre}')
    [ "$CODIGO" = 200 ] || fallo "Crear la cuenta devolvió $CODIGO: $(mensaje_error)"
    id="$(jq -r '.localId // empty' "$TMP/respuesta.json")"
    echo "Cuenta creada: $correo"
  else
    llamar "${API_ADMIN}/accounts:update" < <(CLAVE="$clave" jq -n --arg id "$id" \
      '{localId: $id, password: env.CLAVE, emailVerified: true}')
    [ "$CODIGO" = 200 ] || fallo "Fijar la contraseña devolvió $CODIGO: $(mensaje_error)"
    echo "Cuenta existente: contraseña rotada: $correo"
  fi
  [[ "$id" =~ ^[A-Za-z0-9]{20,40}$ ]] || fallo "La API devolvió un localId inesperado."
  printf -v "$3" '%s' "$clave"
  printf -v "$4" '%s' "$id"
}

# primer_factor CORREO CLAVE: deja en $RESP la respuesta de signInWithPassword.
primer_factor() {
  idp_post "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword" \
    < <(CLAVE="$2" jq -n --arg correo "$1" '{email: $correo, password: env.CLAVE, returnSecureToken: true}')
  [ "$CODIGO" = 200 ] || fallo "El inicio de sesión de $1 devolvió $CODIGO: $(idp_error)"
}

# Código TOTP vigente en $CODIGO_TOTP. Si ya se usó el de esta ventana, espera a la siguiente.
nuevo_codigo_totp() {
  local salida ctr
  while :; do
    salida="$(TOTP_SECRETO="$SECRETO_TOTP" TOTP_PERIODO="$TOTP_PERIODO" TOTP_DIGITOS="$TOTP_DIGITOS" \
      TOTP_ALGORITMO="$TOTP_ALGORITMO" totp_calcular)" || fallo "No se pudo calcular el código TOTP."
    ctr="${salida#* }"
    if [ "$ctr" != "$ULTIMO_CTR" ]; then
      ULTIMO_CTR="$ctr"; CODIGO_TOTP="${salida% *}"; return
    fi
    sleep 2
  done
}

# sesion_aprobador: inicia sesión con contraseña y TOTP; deja el token con segundo factor en
# $TOKEN_APR y el id del enrolamiento en $ID_ENROLAMIENTO.
sesion_aprobador() {
  local pendiente
  primer_factor "$CORREO_APROBADOR" "$CLAVE_APR"
  pendiente="$(dato '.mfaPendingCredential')"
  ID_ENROLAMIENTO="$(dato '.mfaInfo[0].mfaEnrollmentId')"
  [ -n "$pendiente" ] && [ -n "$ID_ENROLAMIENTO" ] || fallo "El aprobador no pidió segundo factor al iniciar sesión."
  nuevo_codigo_totp
  idp_post "https://identitytoolkit.googleapis.com/v2/accounts/mfaSignIn:finalize" \
    < <(PENDIENTE="$pendiente" COD="$CODIGO_TOTP" ID="$ID_ENROLAMIENTO" \
      jq -n '{mfaPendingCredential: env.PENDIENTE, mfaEnrollmentId: env.ID, totpVerificationInfo: {verificationCode: env.COD}}')
  [ "$CODIGO" = 200 ] || fallo "El segundo factor del aprobador devolvió $CODIGO: $(idp_error)"
  TOKEN_APR="$(dato '.idToken')"
  [ -n "$TOKEN_APR" ] || fallo "La respuesta del segundo factor no trae idToken."
}

# enrolar_totp: primer factor, mfaEnrollment:start y mfaEnrollment:finalize con el primer código.
enrolar_totp() {
  local token sesion
  primer_factor "$CORREO_APROBADOR" "$CLAVE_APR"
  if [ -n "$(dato '.mfaPendingCredential')" ]; then
    fallo "El aprobador ya tiene un TOTP de una corrida interrumpida y su secreto no se puede recuperar. Corra el guion con --limpiar."
  fi
  token="$(dato '.idToken')"
  [ -n "$token" ] || fallo "La respuesta del inicio de sesión no trae idToken."
  TOKEN_APR_SIN_TOTP="$token" # token SIN segundo factor, para el caso negativo (decidir sin TOTP)
  idp_post "https://identitytoolkit.googleapis.com/v2/accounts/mfaEnrollment:start" \
    < <(TOKEN="$token" jq -n '{idToken: env.TOKEN, totpEnrollmentInfo: {}}')
  [ "$CODIGO" = 200 ] || fallo "mfaEnrollment:start devolvió $CODIGO: $(idp_error)"
  SECRETO_TOTP="$(dato '.totpSessionInfo.sharedSecretKey')"
  sesion="$(dato '.totpSessionInfo.sessionInfo')"
  TOTP_DIGITOS="$(dato '.totpSessionInfo.verificationCodeLength')"; TOTP_DIGITOS="${TOTP_DIGITOS:-6}"
  TOTP_PERIODO="$(dato '.totpSessionInfo.periodSec')"; TOTP_PERIODO="${TOTP_PERIODO:-30}"
  TOTP_ALGORITMO="$(dato '.totpSessionInfo.hashingAlgorithm')"; TOTP_ALGORITMO="${TOTP_ALGORITMO:-SHA1}"
  [ -n "$SECRETO_TOTP" ] && [ -n "$sesion" ] || fallo "La respuesta de mfaEnrollment:start no trae el secreto o la sesión."
  nuevo_codigo_totp
  ENROLADO=2 # posible: si `finalize` llegara a Google y la respuesta se perdiera, la limpieza lo retira
  idp_post "https://identitytoolkit.googleapis.com/v2/accounts/mfaEnrollment:finalize" \
    < <(TOKEN="$token" SESION="$sesion" COD="$CODIGO_TOTP" \
      jq -n '{idToken: env.TOKEN, displayName: "Prueba de flujos", totpVerificationInfo: {sessionInfo: env.SESION, verificationCode: env.COD}}')
  [ "$CODIGO" = 200 ] || fallo "mfaEnrollment:finalize devolvió $CODIGO: $(idp_error)"
  ENROLADO=1
  echo "TOTP del aprobador enrolado (el secreto solo vive en memoria)."
}

# retiro_por_sesion: si el aprobador no tiene TOTP no hay nada que retirar; si lo tiene, inicia sesión
# con segundo factor y lo retira (mfaEnrollment:withdraw). Se corre en un subshell: puede terminar con
# `fallo`.
retiro_por_sesion() {
  primer_factor "$CORREO_APROBADOR" "$CLAVE_APR"
  if [ -z "$(dato '.mfaPendingCredential')" ]; then
    echo "El aprobador no tiene TOTP: nada que retirar."
    return 0
  fi
  [ -n "$SECRETO_TOTP" ] || return 1
  sesion_aprobador
  idp_post "https://identitytoolkit.googleapis.com/v2/accounts/mfaEnrollment:withdraw" \
    < <(TOKEN="$TOKEN_APR" ID="$ID_ENROLAMIENTO" jq -n '{idToken: env.TOKEN, mfaEnrollmentId: env.ID}')
  [ "$CODIGO" = 200 ] || { echo "mfaEnrollment:withdraw devolvió $CODIGO: $(idp_error)" >&2; return 1; }
}

# retiro_por_administracion (respaldo): accounts:update con `mfa` sin inscripciones. El campo `mfa`
# (MfaInfo, «sobrescribe la información multifactor previa») figura en la referencia REST de
# projects.accounts:update; POR VERIFICAR que un arreglo vacío realmente borre las inscripciones.
# Se comprueba el resultado: tras el cambio, el inicio de sesión ya no debe pedir segundo factor.
retiro_por_administracion() {
  [ -n "$ID_APR" ] || return 1
  llamar "${API_ADMIN}/accounts:update" < <(jq -n --arg id "$ID_APR" '{localId: $id, mfa: {enrollments: []}}')
  [ "$CODIGO" = 200 ] || { echo "accounts:update (mfa) devolvió $CODIGO: $(mensaje_error)" >&2; return 1; }
  ( primer_factor "$CORREO_APROBADOR" "$CLAVE_APR" && [ -z "$(dato '.mfaPendingCredential')" ] )
}

# retirar_totp: se corre en un subshell desde la limpieza.
retirar_totp() {
  if ( retiro_por_sesion ); then return 0; fi
  echo "El retiro con sesión falló; se intenta por la API de administración (por verificar)." >&2
  retiro_por_administracion
}

# ---- API privada de Cloud Run ----
# api METODO RUTA TOKEN_PERSONA [CLAVE_IDEMPOTENCIA]: el cuerpo (POST) llega por la entrada estándar.
# El código HTTP queda en $CODIGO y la respuesta en $TMP/cuerpo.json (datos de negocio de prueba).
api() {
  local metodo="$1" ruta="$2" persona="$3" idem="${4:-}" extra=""
  [ -z "$EMPRESA_ID" ] || extra+="header = \"X-Empresa-Id: $EMPRESA_ID\""$'\n'
  [ -z "$idem" ] || extra+="header = \"$CABECERA_IDEMPOTENCIA: $idem\""$'\n'
  # Las cabeceras (con los dos tokens) viajan por un descriptor, no por argv ni por un archivo.
  if [ "$metodo" = POST ]; then
    CODIGO="$(curl --silent --show-error --max-time 60 \
      --config <(printf 'header = "X-Serverless-Authorization: Bearer %s"\nheader = "Authorization: Bearer %s"\n%s' "$TOKEN_IAM" "$persona" "$extra") \
      --request POST --header 'Content-Type: application/json' --data-binary @- --output "$TMP/cuerpo.json" \
      --write-out '%{http_code}' "${URL%/}${ruta}")" || CODIGO=000
  else
    CODIGO="$(curl --silent --show-error --max-time 60 \
      --config <(printf 'header = "X-Serverless-Authorization: Bearer %s"\nheader = "Authorization: Bearer %s"\n%s' "$TOKEN_IAM" "$persona" "$extra") \
      --output "$TMP/cuerpo.json" --write-out '%{http_code}' "${URL%/}${ruta}" < /dev/null)" || CODIGO=000
  fi
}
ruta_de() { printf '%s' "${1//%s/$2}"; } # RUTA_X ID: reemplaza el %s del patrón por el id
detalle() { jq -r '.detail // .title // .message // "sin detalle"' "$TMP/cuerpo.json" 2>/dev/null || echo "sin detalle"; }
uuid() { cat /proc/sys/kernel/random/uuid; }

# =============================================================================================
info "Comprobaciones previas"
comprobar_proyecto
CLAVE_API_RECURSO="$(gcloud services api-keys list --project="$GC_PROYECTO" \
  --filter='displayName=gc-identidad-web' --format='value(name)')"
[ -n "$CLAVE_API_RECURSO" ] && [ "$(wc -l <<< "$CLAVE_API_RECURSO")" = 1 ] \
  || fallo "No existe una única clave de API gc-identidad-web (la crea Terraform)."
CLAVE_API="$(gcloud services api-keys get-key-string "$CLAVE_API_RECURSO" --project="$GC_PROYECTO" \
  --format='value(keyString)')"
[[ "$CLAVE_API" =~ ^[A-Za-z0-9_-]{30,100}$ ]] || fallo "La clave de API leída no tiene un formato plausible."
URL="$(gcloud run services describe "$GC_SERVICIO" --region "$GC_REGION" --project "$GC_PROYECTO" \
  --format='value(status.url)')"
[[ "$URL" =~ ^https://[A-Za-z0-9.-]+$ ]] || fallo "No se pudo leer la URL del servicio $GC_SERVICIO."

iniciar_credenciales
if [ -n "${GC_IMPERSONAR:-}" ]; then
  [[ "$GC_IMPERSONAR" =~ ^[A-Za-z0-9.@-]+$ ]] || fallo "GC_IMPERSONAR con formato inválido."
  TOKEN_IAM="$(gcloud auth print-identity-token --impersonate-service-account "$GC_IMPERSONAR" --audiences "$URL")"
else
  TOKEN_IAM="$(gcloud auth print-identity-token)"
fi
[ -n "$TOKEN_IAM" ] || fallo "No se pudo obtener el token IAM de Cloud Run."

info "Empresa de prueba y matriz de autoridad ($NIT_PRUEBA)"
bash "$AQUI/alta-empresa.sh" --razon-social "$RAZON_PRUEBA" --nit "$NIT_PRUEBA" --matriz "$AQUI/matriz-empresa-prueba.json"

info "Personas de prueba"
asegurar_cuenta "$CORREO_SOLICITANTE" "Solicitante de prueba (flujos)" CLAVE_SOL ID_SOL
asegurar_cuenta "$CORREO_APROBADOR" "Aprobador de prueba (flujos)" CLAVE_APR ID_APR
asegurar_cuenta "$CORREO_PAGADOR" "Pagador de prueba (flujos)" CLAVE_PAG ID_PAG
sql_remoto "$AQUI/../../db/admin/invitar_persona.sql" \
  "sub=$ID_SOL" "nombre_b64=$(b64 'Solicitante de prueba (flujos)')" "nit=$NIT_PRUEBA" "roles_b64=$(b64 "$ROLES_SOLICITANTE")"
sql_remoto "$AQUI/../../db/admin/invitar_persona.sql" \
  "sub=$ID_APR" "nombre_b64=$(b64 'Aprobador de prueba (flujos)')" "nit=$NIT_PRUEBA" "roles_b64=$(b64 "$ROLES_APROBADOR")"
sql_remoto "$AQUI/../../db/admin/invitar_persona.sql" \
  "sub=$ID_PAG" "nombre_b64=$(b64 'Pagador de prueba (flujos)')" "nit=$NIT_PRUEBA" "roles_b64=$(b64 "$ROLES_PAGADOR")"

info "Sesiones: solicitante y pagador (contraseña) y aprobador (contraseña y TOTP)"
primer_factor "$CORREO_SOLICITANTE" "$CLAVE_SOL"
TOKEN_SOL="$(dato '.idToken')"
[ -n "$TOKEN_SOL" ] && [ -z "$(dato '.mfaPendingCredential')" ] || fallo "El solicitante no obtuvo un token directo."
primer_factor "$CORREO_PAGADOR" "$CLAVE_PAG"
TOKEN_PAG="$(dato '.idToken')"
[ -n "$TOKEN_PAG" ] && [ -z "$(dato '.mfaPendingCredential')" ] || fallo "El pagador no obtuvo un token directo."
enrolar_totp
sesion_aprobador
echo "Sesiones listas."

info "Flujo de punta a punta («$FLUJO_NOMBRE», Bs $IMPORTE)"
for intento in 1 2 3 4 5 6; do
  api GET "$RUTA_EMPRESAS" "$TOKEN_SOL"
  case "$CODIGO" in 429 | 5* | 000) echo "Intento $intento/6: $CODIGO; se reintenta"; sleep 10 ;; *) break ;; esac
done
[ "$CODIGO" = 200 ] || fallo "GET $RUTA_EMPRESAS devolvió $CODIGO: $(detalle)"
EMPRESA_ID="$(jq -r --arg nit "$NIT_PRUEBA" "[.[] | select(($J_EMPRESA_NIT) == \$nit)][0] | $J_ID" "$TMP/cuerpo.json")"
[ -n "$EMPRESA_ID" ] || fallo "El solicitante no ve la empresa $NIT_PRUEBA (¿membresía?)."

api GET "$RUTA_FLUJOS" "$TOKEN_SOL"
[ "$CODIGO" = 200 ] || fallo "GET $RUTA_FLUJOS devolvió $CODIGO: $(detalle)"
FLUJO_ID="$(jq -r --arg n "$FLUJO_NOMBRE" "[.[] | select(($J_FLUJO_NOMBRE) == \$n)][0] | $J_ID" "$TMP/cuerpo.json")"
[ -n "$FLUJO_ID" ] || fallo "No se encontró el flujo «$FLUJO_NOMBRE» en la empresa."

api POST "$RUTA_INSTANCIAS" "$TOKEN_SOL" "$(uuid)" < <(cuerpo_instancia "$FLUJO_ID")
[ "$CODIGO" = 201 ] || fallo "POST $RUTA_INSTANCIAS devolvió $CODIGO: $(detalle)"
INSTANCIA_ID="$(jq -r "$J_ID" "$TMP/cuerpo.json")"
[ -n "$INSTANCIA_ID" ] || fallo "La respuesta no trae el id de la instancia."
echo "Instancia $(jq -r "$J_CODIGO" "$TMP/cuerpo.json") iniciada."

COMPROBO_NEGATIVOS=0
COMPROBO_PAGO=0
ESTADO=""
decidir_esperando_403() { # TOKEN ERE_DETALLE DESCRIPCION: la decisión debe dar 403 y un detail que cumpla el ERE
  api POST "$(ruta_de "$RUTA_DECISIONES" "$INSTANCIA_ID")" "$1" "$(uuid)" < <(cuerpo_decision)
  [ "$CODIGO" = 403 ] || fallo "$3: se esperaba 403 y hubo $CODIGO."
  detalle | grep -Eiq "$2" || fallo "$3: el 403 no trae el detalle esperado («$2»): $(detalle)"
  echo "OK    $3: 403"
}
for ((vuelta = 1; vuelta <= MAX_PASOS; vuelta++)); do
  api GET "$(ruta_de "$RUTA_INSTANCIA" "$INSTANCIA_ID")" "$TOKEN_SOL"
  [ "$CODIGO" = 200 ] || fallo "GET de la instancia devolvió $CODIGO: $(detalle)"
  ESTADO="$(jq -r "$J_ESTADO" "$TMP/cuerpo.json")"
  [ "$ESTADO" != "$ESTADO_COMPLETADA" ] || break
  case "$ESTADOS_FALLIDOS" in *" $ESTADO "*) fallo "La instancia terminó en estado «$ESTADO» (se esperaba $ESTADO_COMPLETADA)." ;; esac
  PASO="$(jq -r "$J_PASO_ACTUAL" "$TMP/cuerpo.json")"
  TIPO="$(jq -r "$J_PENDIENTE_TIPO" "$TMP/cuerpo.json")"
  case "$TIPO" in
    "$TIPO_DECISION")
      echo "Paso $PASO: decisión pendiente (rol $(jq -r "$J_PENDIENTE_ROL" "$TMP/cuerpo.json"))."
      if [ "$COMPROBO_NEGATIVOS" = 0 ]; then
        # Controles negativos, solo con la primera decisión: ni el solicitante ni el aprobador sin
        # segundo factor pueden decidir.
        decidir_esperando_403 "$TOKEN_SOL" "$RE_DETALLE_403_SOLICITANTE" "el solicitante no puede decidir"
        decidir_esperando_403 "$TOKEN_APR_SIN_TOTP" "$RE_DETALLE_403_SIN_TOTP" "el aprobador sin TOTP no puede decidir"
        COMPROBO_NEGATIVOS=1
      fi
      sesion_aprobador # token con segundo factor vigente para esta decisión
      api POST "$(ruta_de "$RUTA_DECISIONES" "$INSTANCIA_ID")" "$TOKEN_APR" "$(uuid)" < <(cuerpo_decision)
      [ "$CODIGO" = 201 ] || fallo "La decisión del aprobador devolvió $CODIGO: $(detalle)" ;;
    "$TIPO_MANUAL")
      ROL_PASO="$(jq -r "$J_PENDIENTE_ROL" "$TMP/cuerpo.json")"
      if [ "$ROL_PASO" = "$ROL_PAGO" ]; then
        if [ "$COMPROBO_PAGO" = 0 ]; then
          # Control negativo, solo con el primer pago: quien solicitó no puede pagar (bloque 18).
          api POST "$(ruta_de "$RUTA_ACCIONES" "$INSTANCIA_ID")" "$TOKEN_SOL" "$(uuid)" < <(cuerpo_paso)
          [ "$CODIGO" = 403 ] || fallo "El solicitante no debía poder pagar: se esperaba 403 y hubo $CODIGO."
          detalle | grep -Eiq "$RE_DETALLE_403_PAGO" || fallo "El 403 del pago no trae el detalle esperado: $(detalle)"
          echo "OK    el solicitante no puede pagar: 403"
          COMPROBO_PAGO=1
        fi
        echo "Paso $PASO: manual (pago), lo ejecuta el pagador."
        QUIEN="$TOKEN_PAG"
      else
        echo "Paso $PASO: manual, lo ejecuta el solicitante."
        QUIEN="$TOKEN_SOL"
      fi
      api POST "$(ruta_de "$RUTA_ACCIONES" "$INSTANCIA_ID")" "$QUIEN" "$(uuid)" < <(cuerpo_paso)
      [ "$CODIGO" = 201 ] || fallo "El paso manual devolvió $CODIGO: $(detalle)" ;;
    *) fallo "Tipo de paso pendiente desconocido o ausente («$TIPO») en el paso $PASO." ;;
  esac
done
[ "$ESTADO" = "$ESTADO_COMPLETADA" ] || fallo "La instancia no se completó en $MAX_PASOS vueltas (estado «$ESTADO»)."

api GET "$(ruta_de "$RUTA_ACCIONES" "$INSTANCIA_ID")" "$TOKEN_SOL"
[ "$CODIGO" = 200 ] || fallo "GET de las acciones devolvió $CODIGO: $(detalle)"
# La cadena de la bitácora: cada acción apunta a la huella de la anterior.
jq -e "length > 0 and ([range(1; length) as \$i | select((.[\$i] | $J_HUELLA_PREVIA) != (.[\$i - 1] | $J_HUELLA))] | length == 0)" \
  "$TMP/cuerpo.json" >/dev/null || fallo "La cadena de huellas de la bitácora no es continua."
echo "OK    instancia completada con $(jq 'length' "$TMP/cuerpo.json") acciones encadenadas."

info "Listo"
echo "Flujo de punta a punta en staging: correcto. (El retiro del TOTP sigue a continuación.)"
