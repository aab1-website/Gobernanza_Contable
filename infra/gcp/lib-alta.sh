#!/usr/bin/env bash
# Gobernanza Contable — funciones comunes de los guiones de alta (bloque 14). Se carga con `source`;
# no hace nada por sí sola. Lo usan alta-empresa.sh, invitar-persona.sh y probar-flujos-staging.sh.
#
# Reglas que cumple cada función (las mismas de crear-usuario-prueba.sh):
#   - Ningún secreto va en argv ni se imprime ni se escribe en archivos: el token de acceso vive en
#     una variable y viaja a curl por `--config <(printf …)` (un descriptor, no un archivo), y las
#     contraseñas solo pasan por el entorno de jq. No se admite xtrace (`set -x`), que los mostraría.
#   - Pasa siempre --project y no cambia la configuración de gcloud.
#   - Los valores que viajan en la línea de comandos remota se validan con una lista de caracteres
#     permitidos (nombres y roles van en base64).
#
# Variables esperadas del guion que la carga (con sus valores por defecto): GC_PROYECTO, GC_NUMERO,
# GC_VM, GC_ZONA. `iniciar_credenciales` crea $TMP (solo para la respuesta filtrada de `llamar`, sin
# secretos) y lee el token de acceso; el trap que borra $TMP lo define cada guion.
# shellcheck shell=bash
# shellcheck disable=SC2034  # API_ADMIN y CODIGO los consumen los guiones que cargan esta biblioteca

[[ $- == *x* ]] && { echo "No se admite xtrace (expondría secretos)." >&2; exit 2; }
unset BASH_XTRACEFD

GC_PROYECTO="${GC_PROYECTO:-gobernanza-contable}"
GC_NUMERO="${GC_NUMERO:-1062033118366}"
GC_VM="${GC_VM:-gc-postgres-1}"
GC_ZONA="${GC_ZONA:-us-east1-b}"
GC_REGION="${GC_REGION:-us-east1}"
# Administración de cuentas de Identity Platform (ya la usa crear-usuario-prueba.sh).
API_ADMIN="https://identitytoolkit.googleapis.com/v1/projects/${GC_PROYECTO}"

info() { printf '\n== %s\n' "$*"; }
fallo() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

requerir_comandos() {
  local cmd
  for cmd in "$@"; do
    command -v "$cmd" >/dev/null || fallo "No se encontró $cmd."
  done
}

# Comprueba que el proyecto de gcloud es el esperado (por número) antes de tocar nada.
comprobar_proyecto() {
  local numero
  numero="$(gcloud projects describe "$GC_PROYECTO" --format='value(projectNumber)')"
  [ "$numero" = "$GC_NUMERO" ] || fallo "El proyecto $GC_PROYECTO tiene el número '$numero', no $GC_NUMERO."
}

# Valida que una opción tenga valor: necesita_valor $# "$1" (antes de `shift 2`).
necesita_valor() { [ "$1" -ge 2 ] || fallo "La opción $2 necesita un valor."; }

# Crea $TMP (700) y lee el token de acceso de gcloud en $TOKEN_ACCESO (solo en memoria).
iniciar_credenciales() {
  TMP="$(mktemp -d)"
  chmod 700 "$TMP"
  TOKEN_ACCESO="$(gcloud auth print-access-token)" \
    || fallo "gcloud no pudo dar el token de acceso (¿sesión vencida? Inicie sesión con gcloud)."
  [ -n "$TOKEN_ACCESO" ] || fallo "gcloud devolvió un token de acceso vacío."
}

# llamar URL < cuerpo.json: POST con las credenciales de administrador. El código HTTP queda en
# $CODIGO. A $TMP/respuesta.json va solo {localId, error}: la respuesta completa (que puede traer
# passwordHash y salt) nunca se guarda ni se imprime.
llamar() {
  local salida
  salida="$(curl --silent --show-error \
    --config <(printf 'header = "Authorization: Bearer %s"\nheader = "x-goog-user-project: %s"\n' "$TOKEN_ACCESO" "$GC_PROYECTO") \
    --request POST \
    --header 'Content-Type: application/json' --data-binary @- \
    --write-out $'\n%{http_code}' "$1")" \
    || fallo "No se pudo contactar con la API de Identity Toolkit."
  CODIGO="${salida##*$'\n'}"
  printf '%s' "${salida%$'\n'*}" \
    | jq '{localId: (.localId // (.users[0].localId? // null)), error: .error}' > "$TMP/respuesta.json" 2>/dev/null \
    || echo '{}' > "$TMP/respuesta.json"
}
mensaje_error() { jq -r '.error.message // "sin detalle"' "$TMP/respuesta.json" 2>/dev/null || echo "sin detalle"; }

# Valida correo y NIT (forma estricta: van en cuerpos JSON y en líneas de comandos).
validar_correo() { [[ "$1" =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$ ]] || fallo "Correo con formato inválido."; }
validar_nit() { [[ "$1" =~ ^[A-Za-z0-9-]{5,20}$ ]] || fallo "NIT con formato inválido (5 a 20 letras, números o guion)."; }

b64() { printf '%s' "$1" | base64 -w0; }

# sql_remoto ARCHIVO nombre=valor…: corre el SQL por IAP como `postgres` en la VM, con cada par como
# variable de psql (-v). El SQL viaja por la entrada estándar. Los valores solo pueden contener
# letras, números y . _ + = / -, que es lo que producen base64, los NIT y los localId.
sql_remoto() {
  local archivo="$1"; shift
  local vars="" par
  for par in "$@"; do
    [[ "$par" =~ ^[a-z0-9_]+=[A-Za-z0-9._+=/-]*$ ]] || fallo "Variable de psql con caracteres no permitidos."
    vars+=" -v ${par}"
  done
  # shellcheck disable=SC2086  # $vars se compone arriba solo con pares validados
  gcloud compute ssh "$GC_VM" --zone "$GC_ZONA" --tunnel-through-iap --project "$GC_PROYECTO" --quiet \
    --command "sudo -u postgres psql -X -q -v ON_ERROR_STOP=1 -d gobernanza${vars} -f -" < "$archivo"
}

# totp_calcular: imprime «código contador» para el secreto TOTP en TOTP_SECRETO (base32, RFC 4648),
# con TOTP_PERIODO (30), TOTP_DIGITOS (6) y TOTP_ALGORITMO (SHA1) opcionales. TOTP_AHORA (segundos
# de época) existe solo para las pruebas. El secreto llega por el entorno del proceso de Node, no
# por argv.
TOTP_JS='
const c = require("node:crypto");
const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
let bits = "";
for (const ch of (process.env.TOTP_SECRETO || "").replace(/=+$/, "").toUpperCase()) {
  const v = A.indexOf(ch);
  if (v < 0) { console.error("secreto no es base32"); process.exit(2); }
  bits += v.toString(2).padStart(5, "0");
}
const bytes = [];
for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
const periodo = Number(process.env.TOTP_PERIODO || 30);
const digitos = Number(process.env.TOTP_DIGITOS || 6);
const alg = (process.env.TOTP_ALGORITMO || "SHA1").toLowerCase().replace(/[^a-z0-9]/g, "");
const ahora = process.env.TOTP_AHORA ? Number(process.env.TOTP_AHORA) : Math.floor(Date.now() / 1000);
const contador = Math.floor(ahora / periodo);
const b = Buffer.alloc(8);
b.writeBigUInt64BE(BigInt(contador));
const h = c.createHmac(alg === "sha256" || alg === "sha512" ? alg : "sha1", Buffer.from(bytes)).update(b).digest();
const o = h[h.length - 1] & 15;
const n = (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 10 ** digitos;
process.stdout.write(String(n).padStart(digitos, "0") + " " + contador);
'
totp_calcular() { node -e "$TOTP_JS"; }
