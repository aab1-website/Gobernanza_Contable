#!/usr/bin/env bash
# Gobernanza Contable — invitación de una persona a una empresa, por guion (bloque 14, D1 opción a).
#
# 1. Crea (o reutiliza) la cuenta de la persona en Identity Platform con la API de administración.
#    - google:   la cuenta se crea con el correo verificado y sin contraseña; la persona entra con el
#                botón de Google y Identity Platform la reconoce por el correo.
#    - password: la cuenta se crea con una contraseña aleatoria que nadie conoce (solo vive en una
#                variable) y Identity Platform envía a la persona SU correo de restablecimiento, con
#                el que ella fija su contraseña. El guion nunca pide, muestra ni guarda enlaces ni
#                claves: la respuesta de la API se descarta.
# 2. Por IAP y como `postgres` en la VM, corre db/admin/invitar_persona.sql: la persona, su
#    membresía en la empresa y sus roles. Idempotente y aditivo.
#
# Repetirlo reutiliza la cuenta; el correo de restablecimiento solo se vuelve a enviar con
# --reenviar-correo. Una persona dada de baja o con la membresía dada de baja no se reactiva en
# silencio: hace falta --reactivar. La empresa debe existir (alta-empresa.sh) y cada rol existir en ella, salvo el
# reservado «Administrador de la empresa» (D9), que se crea.
#
# Uso:   bash infra/gcp/invitar-persona.sh --correo ana@empresa.bo --nombre "Ana Pérez" \
#            --nit 1023456789 --roles "Solicitante,Compras" [--proveedor google|password] [--reenviar-correo] [--reactivar]
# Variables: GC_PROYECTO, GC_NUMERO, GC_VM, GC_ZONA (ver lib-alta.sh).
#
# Endpoints de Identity Toolkit (referencia REST oficial, consultada el 2026-12-02):
#   accounts:lookup, accounts (crear) y accounts:update: ya los usa crear-usuario-prueba.sh.
#   POST v1/projects/{id}/accounts:sendOobCode (requestType PASSWORD_RESET, returnOobLink false):
#     verificado en la referencia.
#   POR VERIFICAR con una cuenta real: que el inicio con Google de la persona se enlace a la cuenta
#   creada aquí (mismo localId) según la política de «una cuenta por correo» del proyecto. Si no se
#   enlazara, la persona entraría con otro `sub` y la API respondería sin membresía.
set -euo pipefail
[[ $- == *x* ]] && { echo "No se admite xtrace (expondría secretos)." >&2; exit 2; }
unset BASH_XTRACEFD
umask 077

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=infra/gcp/lib-alta.sh
source "$AQUI/lib-alta.sh"

CORREO="" NOMBRE="" NIT="" ROLES="" PROVEEDOR="google" REENVIAR=0 REACTIVAR=no
while [ $# -gt 0 ]; do
  case "$1" in
    --correo) necesita_valor $# "$1"; CORREO="$2"; shift 2 ;;
    --nombre) necesita_valor $# "$1"; NOMBRE="$2"; shift 2 ;;
    --nit) necesita_valor $# "$1"; NIT="$2"; shift 2 ;;
    --roles) necesita_valor $# "$1"; ROLES="$2"; shift 2 ;;
    --proveedor) necesita_valor $# "$1"; PROVEEDOR="$2"; shift 2 ;;
    --reenviar-correo) REENVIAR=1; shift ;;
    --reactivar) REACTIVAR=si; shift ;;
    *) fallo "Opción desconocida: $1" ;;
  esac
done
[ -n "$CORREO" ] || fallo "Falta --correo."
[ -n "$NOMBRE" ] || fallo "Falta --nombre."
[ -n "$NIT" ] || fallo "Falta --nit."
[ -n "$ROLES" ] || fallo "Falta --roles (nombres separados por comas)."
case "$PROVEEDOR" in google | password) ;; *) fallo "--proveedor debe ser google o password." ;; esac
requerir_comandos jq curl gcloud openssl base64
validar_correo "$CORREO"
validar_nit "$NIT"
[ "${#NOMBRE}" -le 200 ] || fallo "El nombre excede 200 caracteres."
[[ "$NOMBRE" != *[[:cntrl:]]* ]] || fallo "El nombre tiene caracteres de control."
# Roles: lista separada por comas, sin vacíos ni repetidos de más; cada uno de 1 a 100 caracteres.
ROLES_JSON="$(jq -cn --arg r "$ROLES" '$r | split(",") | map(gsub("^\\s+|\\s+$"; ""))')"
jq -e 'length > 0 and all(.[]; length > 0 and length <= 100 and (test("[[:cntrl:]]") | not))' <<< "$ROLES_JSON" >/dev/null \
  || fallo "Lista de roles inválida."

comprobar_proyecto
TMP=""
trap '[ -z "$TMP" ] || rm -rf "$TMP"; unset CLAVE' EXIT
iniciar_credenciales

info "Cuenta en Identity Platform ($CORREO, proveedor $PROVEEDOR)"
llamar "${API_ADMIN}/accounts:lookup" < <(jq -n --arg correo "$CORREO" '{email: [$correo]}')
[ "$CODIGO" = 200 ] || fallo "accounts:lookup devolvió $CODIGO: $(mensaje_error)"
LOCAL_ID="$(jq -r '.localId // empty' "$TMP/respuesta.json")"
[ -z "$LOCAL_ID" ] || [[ "$LOCAL_ID" =~ ^[A-Za-z0-9]{20,40}$ ]] || fallo "La API devolvió un localId inesperado."

# Comprobación previa, SOLO DE LECTURA (por IAP): la empresa, los roles y, si la cuenta ya existe,
# que la persona o su membresía no estén dadas de baja. Si falla, todavía no se creó nada ni se
# envió ningún correo.
info "Comprobación previa en la base (solo lectura, por IAP)"
sql_remoto "$AQUI/../../db/admin/verificar_invitacion.sql" \
  "nit=$NIT" "roles_b64=$(b64 "$ROLES_JSON")" "sub=$LOCAL_ID" "reactivar=$REACTIVAR"
echo "Empresa y roles verificados."

CREADA=0
if [ -z "$LOCAL_ID" ]; then
  if [ "$PROVEEDOR" = "password" ]; then
    # Contraseña que nadie conoce: cumple la política y se descarta al terminar el guion.
    CLAVE="Aa1$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32)"
    [ "${#CLAVE}" -ge 12 ] || fallo "No se pudo generar la contraseña."
    llamar "${API_ADMIN}/accounts" < <(CLAVE="$CLAVE" jq -n --arg correo "$CORREO" --arg nombre "$NOMBRE" \
      '{email: $correo, password: env.CLAVE, emailVerified: true, displayName: $nombre}')
    unset CLAVE
  else
    llamar "${API_ADMIN}/accounts" < <(jq -n --arg correo "$CORREO" --arg nombre "$NOMBRE" \
      '{email: $correo, emailVerified: true, displayName: $nombre}')
  fi
  [ "$CODIGO" = 200 ] || fallo "Crear la cuenta devolvió $CODIGO: $(mensaje_error)"
  LOCAL_ID="$(jq -r '.localId // empty' "$TMP/respuesta.json")"
  CREADA=1
  echo "Cuenta creada."
else
  echo "Cuenta existente: se reutiliza."
fi
[[ "$LOCAL_ID" =~ ^[A-Za-z0-9]{20,40}$ ]] || fallo "La API devolvió un localId inesperado."

if [ "$PROVEEDOR" = "password" ] && { [ "$CREADA" = 1 ] || [ "$REENVIAR" = 1 ]; }; then
  info "Correo de restablecimiento de contraseña (lo envía Identity Platform)"
  # returnOobLink=false: no se pide el enlace, solo que Identity Platform lo envíe a la persona.
  llamar "${API_ADMIN}/accounts:sendOobCode" < <(jq -n --arg correo "$CORREO" \
    '{requestType: "PASSWORD_RESET", email: $correo, returnOobLink: false}')
  [ "$CODIGO" = 200 ] || fallo "sendOobCode devolvió $CODIGO: $(mensaje_error)"
  echo "Correo enviado a $CORREO."
fi

info "Persona, membresía y roles en la base (por IAP)"
sql_remoto "$AQUI/../../db/admin/invitar_persona.sql" \
  "sub=$LOCAL_ID" "nombre_b64=$(b64 "$NOMBRE")" "nit=$NIT" "roles_b64=$(b64 "$ROLES_JSON")" "reactivar=$REACTIVAR"

info "Listo"
echo "$CORREO queda invitada a la empresa $NIT con los roles indicados."
