#!/usr/bin/env bash
# Gobernanza Contable — persona y empresa de prueba para la prueba de identidad del CI (bloque 6).
#
# 0. Antes de tocar nada comprueba que gh está autenticado y puede escribir en el repositorio, y lee
#    y valida la clave de API: si algo falla, el guion se detiene SIN haber rotado la contraseña.
# 1. Crea (o reutiliza) la persona de prueba en Identity Platform con la API de administración.
# 2. Genera una contraseña aleatoria que cumple la política (12+ con mayúscula, minúscula y
#    número), la fija en esa persona y la envía por tubería a `gh secret set
#    PRUEBA_IDENTIDAD_CLAVE_STAGING`: no se muestra, no va en argv y no queda en archivos.
# 3. Fija la variable de GitHub PRUEBA_IDENTIDAD_CORREO y el secreto IDP_API_KEY (la clave de API
#    restringida «gc-identidad-web», leída con `gcloud services api-keys get-key-string` sin mostrarla;
#    secreto y no variable para que GitHub la enmascare en los registros).
# 4. Por IAP, como `postgres` en la VM, inserta de forma idempotente: la persona (usuario.sub_idp =
#    localId), la «Empresa de prueba» (NIT ficticio marcado PRUEBA-) y la membresía. Solo datos de
#    prueba; ningún dato real.
#
# Idempotente: repetirlo reutiliza la persona y la empresa y ROTA la contraseña (y el secreto).
# Pasa siempre --project y no cambia la configuración de gcloud. El token de acceso viaja en un
# archivo temporal 600 (curl --config), nunca en argv. Requiere gh con permiso de escritura en
# secretos y variables del repositorio, y que la migración 0002 ya esté aplicada en la VM.
#
# Correo: el dominio reservado `.invalid` (RFC 2606) no puede recibir mensajes reales. Identity
# Platform solo exige un correo bien formado; si la API lo rechazara, el guion se detiene con su
# mensaje y se puede indicar otro con PRUEBA_IDENTIDAD_CORREO (un buzón que no sea de una persona).
#
# Uso:   bash infra/gcp/crear-usuario-prueba.sh
# Variables: GC_PROYECTO (gobernanza-contable), GC_NUMERO (1062033118366), GC_REPO
# (aab1-website/Gobernanza_Contable), GC_VM (gc-postgres-1), GC_ZONA (us-east1-b),
# PRUEBA_IDENTIDAD_CORREO (prueba-identidad@gobernanza-contable.invalid).
set -euo pipefail
umask 077

GC_PROYECTO="${GC_PROYECTO:-gobernanza-contable}"
GC_NUMERO="${GC_NUMERO:-1062033118366}"
GC_REPO="${GC_REPO:-aab1-website/Gobernanza_Contable}"
GC_VM="${GC_VM:-gc-postgres-1}"
GC_ZONA="${GC_ZONA:-us-east1-b}"
CORREO="${PRUEBA_IDENTIDAD_CORREO:-prueba-identidad@gobernanza-contable.invalid}"
NIT_PRUEBA="PRUEBA-0000001"
API="https://identitytoolkit.googleapis.com/v1/projects/${GC_PROYECTO}"

info() { printf '\n== %s\n' "$*"; }
fallo() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

for cmd in jq curl gcloud gh openssl; do
  command -v "$cmd" >/dev/null || fallo "No se encontró $cmd."
done
# El correo se usa en un cuerpo JSON y en variables de GitHub: forma estricta.
[[ "$CORREO" =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$ ]] || fallo "Correo de prueba con formato inválido."

numero="$(gcloud projects describe "$GC_PROYECTO" --format='value(projectNumber)')"
[ "$numero" = "$GC_NUMERO" ] || fallo "El proyecto $GC_PROYECTO tiene el número '$numero', no $GC_NUMERO."

info "Comprobaciones previas (nada se modifica todavía)"
gh auth status >/dev/null 2>&1 || fallo "gh no está autenticado."
gh secret list --repo "$GC_REPO" >/dev/null 2>&1 \
  || fallo "gh no puede acceder a los secretos de $GC_REPO (permisos o repositorio)."
CLAVE_API_RECURSO="$(gcloud services api-keys list --project="$GC_PROYECTO" \
  --filter='displayName=gc-identidad-web' --format='value(name)')"
[ -n "$CLAVE_API_RECURSO" ] || fallo "No existe la clave de API gc-identidad-web (la crea Terraform)."
[ "$(wc -l <<< "$CLAVE_API_RECURSO")" = 1 ] || fallo "Hay más de una clave gc-identidad-web."
# La clave de API es un identificador público restringido, pero no se muestra ni va en argv.
VALOR_CLAVE_API="$(gcloud services api-keys get-key-string "$CLAVE_API_RECURSO" --project="$GC_PROYECTO" \
  --format='value(keyString)')"
[[ "$VALOR_CLAVE_API" =~ ^[A-Za-z0-9_-]{30,100}$ ]] || fallo "La clave de API leída está vacía o no tiene un formato plausible."
echo "Listo para continuar."

TMP="$(mktemp -d)"
chmod 700 "$TMP"
trap 'rm -rf "$TMP"; unset CLAVE VALOR_CLAVE_API' EXIT
(
  umask 077
  printf 'header = "Authorization: Bearer %s"\nheader = "x-goog-user-project: %s"\n' \
    "$(gcloud auth print-access-token)" "$GC_PROYECTO" > "$TMP/curl.cfg"
)
chmod 600 "$TMP/curl.cfg"

# llamar URL < <(…): el cuerpo JSON llega por la entrada estándar (con sustitución de procesos y no
# con una tubería, para que $CODIGO quede en el shell principal). La respuesta completa (que puede
# traer passwordHash y salt de la cuenta) solo vive en una variable: a $TMP/respuesta.json va
# únicamente {localId, error}. El código HTTP queda en $CODIGO.
llamar() {
  local salida
  salida="$(curl --silent --show-error --config "$TMP/curl.cfg" --request POST \
    --header 'Content-Type: application/json' --data-binary @- \
    --write-out $'\n%{http_code}' "$1")" \
    || fallo "No se pudo contactar con la API de Identity Toolkit."
  CODIGO="${salida##*$'\n'}"
  printf '%s' "${salida%$'\n'*}" \
    | jq '{localId: (.localId // (.users[0].localId? // null)), error: .error}' > "$TMP/respuesta.json" 2>/dev/null \
    || echo '{}' > "$TMP/respuesta.json"
}
mensaje_error() { jq -r '.error.message // "sin detalle"' "$TMP/respuesta.json" 2>/dev/null || echo "sin detalle"; }

info "Persona de prueba en Identity Platform ($CORREO)"
llamar "${API}/accounts:lookup" < <(jq -n --arg correo "$CORREO" '{email: [$correo]}')
[ "$CODIGO" = 200 ] || fallo "accounts:lookup devolvió $CODIGO: $(mensaje_error)"
LOCAL_ID="$(jq -r '.users[0].localId // empty' "$TMP/respuesta.json")"

# Contraseña aleatoria (solo en esta variable): prefijo fijo que garantiza mayúscula, minúscula y
# número, más 32 caracteres alfanuméricos aleatorios.
CLAVE="Aa1$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32)"
[ "${#CLAVE}" -ge 12 ] || fallo "No se pudo generar la contraseña."

if [ -z "$LOCAL_ID" ]; then
  # `env.CLAVE`, solo en el entorno de jq, evita que la contraseña pase por argv (jq --arg la
  # mostraría en `ps`).
  llamar "${API}/accounts" < <(CLAVE="$CLAVE" jq -n --arg correo "$CORREO" '{email: $correo, password: env.CLAVE, emailVerified: true, displayName: "Persona de prueba (identidad)"}')
  [ "$CODIGO" = 200 ] || fallo "Crear la persona devolvió $CODIGO: $(mensaje_error)"
  LOCAL_ID="$(jq -r '.localId // empty' "$TMP/respuesta.json")"
  echo "Persona creada."
else
  llamar "${API}/accounts:update" < <(CLAVE="$CLAVE" jq -n --arg id "$LOCAL_ID" '{localId: $id, password: env.CLAVE}')
  [ "$CODIGO" = 200 ] || fallo "Fijar la contraseña devolvió $CODIGO: $(mensaje_error)"
  echo "Persona existente: contraseña rotada."
fi
[[ "$LOCAL_ID" =~ ^[A-Za-z0-9]{20,40}$ ]] || fallo "La API devolvió un localId inesperado."

info "Secreto y variables de GitHub ($GC_REPO)"
printf '%s' "$CLAVE" | gh secret set PRUEBA_IDENTIDAD_CLAVE_STAGING --repo "$GC_REPO"
unset CLAVE
printf '%s' "$CORREO" | gh variable set PRUEBA_IDENTIDAD_CORREO --repo "$GC_REPO"
printf '%s' "$VALOR_CLAVE_API" | gh secret set IDP_API_KEY --repo "$GC_REPO"
echo "Fijados: secretos PRUEBA_IDENTIDAD_CLAVE_STAGING e IDP_API_KEY, variable PRUEBA_IDENTIDAD_CORREO."

info "Persona, empresa y membresía en la base (por IAP)"
# LOCAL_ID pasó la validación alfanumérica: es seguro en la línea de comandos remota. El SQL viaja
# por la entrada estándar y usa :'sub' (comillas de psql) para no concatenar texto.
gcloud compute ssh "$GC_VM" --zone "$GC_ZONA" --tunnel-through-iap --project "$GC_PROYECTO" --quiet \
  --command "sudo -u postgres psql -X -q -v ON_ERROR_STOP=1 -d gobernanza -v sub=$LOCAL_ID -v nit=$NIT_PRUEBA -f -" <<'SQL'
BEGIN;
INSERT INTO usuario (sub_idp, nombre, activo)
VALUES (:'sub', 'Persona de prueba (identidad)', true)
ON CONFLICT (sub_idp) DO UPDATE SET nombre = EXCLUDED.nombre, activo = true;

INSERT INTO empresa (razon_social, nit)
VALUES ('Empresa de prueba', :'nit')
ON CONFLICT (nit) DO NOTHING;

INSERT INTO membresia (empresa_id, usuario_id, activa)
SELECT e.id, u.id, true
  FROM empresa e, usuario u
 WHERE e.nit = :'nit' AND u.sub_idp = :'sub'
ON CONFLICT (empresa_id, usuario_id) DO UPDATE SET activa = true;
COMMIT;
SQL

info "Listo"
echo "La prueba de identidad del CI usa la persona $CORREO y la «Empresa de prueba» ($NIT_PRUEBA)."
