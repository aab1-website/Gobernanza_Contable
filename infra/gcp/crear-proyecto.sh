#!/usr/bin/env bash
# Gobernanza Contable — creación del proyecto en Google Cloud.
#
# Qué hace (y nada más):
#   1. Crea el proyecto, si no existe.
#   2. Lo vincula a la cuenta de facturación indicada (el nivel gratuito la exige).
#   3. Habilita las API que usa la arquitectura.
#   4. Crea un presupuesto de alerta de importe mínimo para avisar de cualquier cargo.
#
# Qué NO hace: no crea máquinas, bases de datos, depósitos ni ningún recurso facturable,
# y no cambia la configuración activa de gcloud (no toca el proyecto por defecto de otras sesiones).
#
# Es idempotente: puede ejecutarse varias veces sin duplicar nada.
#
# Uso:
#   BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX ./crear-proyecto.sh
# Variables opcionales:
#   PROJECT_ID   (por defecto: gobernanza-contable)  Debe ser único en todo Google Cloud.
#   REGION       (por defecto: us-east1)             Región del nivel gratuito más cercana a Bolivia.
#   ORGANIZATION o FOLDER                            Si el proyecto debe colgar de una organización o carpeta.
#   PRESUPUESTO  (por defecto: 1USD)                 Debe estar en la moneda de la cuenta de facturación.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-gobernanza-contable}"
PROJECT_NAME="Gobernanza Contable"
REGION="${REGION:-us-east1}"
BILLING_ACCOUNT="${BILLING_ACCOUNT:-}"
PRESUPUESTO="${PRESUPUESTO:-1USD}"
NOMBRE_PRESUPUESTO="Gobernanza Contable - alerta nivel gratuito"

APIS=(
  cloudresourcemanager.googleapis.com
  serviceusage.googleapis.com
  iam.googleapis.com
  iamcredentials.googleapis.com
  run.googleapis.com
  cloudbuild.googleapis.com
  artifactregistry.googleapis.com
  secretmanager.googleapis.com
  compute.googleapis.com
  storage.googleapis.com
  identitytoolkit.googleapis.com
  logging.googleapis.com
  monitoring.googleapis.com
  billingbudgets.googleapis.com
)

info() { printf '\n== %s\n' "$*"; }
fallo() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

command -v gcloud >/dev/null || fallo "No se encontró gcloud en este equipo."

CUENTA="$(gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null | head -n1)"
[ -n "$CUENTA" ] || fallo "No hay una sesión activa de gcloud. Inicie sesión con: gcloud auth login"
info "Sesión de gcloud: $CUENTA"

# --- Cuenta de facturación ---
if [ -z "$BILLING_ACCOUNT" ]; then
  mapfile -t ABIERTAS < <(gcloud billing accounts list --filter=open=true --format='value(name)')
  if [ "${#ABIERTAS[@]}" -eq 1 ]; then
    BILLING_ACCOUNT="${ABIERTAS[0]##*/}"
  else
    echo "Hay ${#ABIERTAS[@]} cuentas de facturación abiertas. Indique cuál usar con BILLING_ACCOUNT=..."
    gcloud billing accounts list --filter=open=true --format='table(name.basename():label=ID, displayName:label=NOMBRE)'
    exit 2
  fi
fi
info "Cuenta de facturación: $BILLING_ACCOUNT"

# --- Proyecto ---
if gcloud projects describe "$PROJECT_ID" --format='value(projectId)' >/dev/null 2>&1; then
  info "El proyecto $PROJECT_ID ya existe; se reutiliza."
else
  info "Creando el proyecto $PROJECT_ID"
  PADRE=()
  [ -n "${ORGANIZATION:-}" ] && PADRE=(--organization="$ORGANIZATION")
  [ -n "${FOLDER:-}" ] && PADRE=(--folder="$FOLDER")
  gcloud projects create "$PROJECT_ID" \
    --name="$PROJECT_NAME" \
    --labels=proyecto=gobernanza-contable,nivel=gratuito \
    --no-enable-cloud-apis \
    "${PADRE[@]}" \
    || fallo "No se pudo crear el proyecto. Si el identificador ya está en uso, repita con PROJECT_ID=otro-nombre."
fi
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"

# --- Facturación ---
ACTUAL="$(gcloud billing projects describe "$PROJECT_ID" --format='value(billingAccountName)' 2>/dev/null || true)"
if [ "$ACTUAL" = "billingAccounts/$BILLING_ACCOUNT" ]; then
  info "La facturación ya está vinculada."
else
  info "Vinculando la cuenta de facturación"
  gcloud billing projects link "$PROJECT_ID" --billing-account="$BILLING_ACCOUNT" >/dev/null
fi

# --- API ---
info "Habilitando ${#APIS[@]} API (puede tardar un par de minutos)"
gcloud services enable "${APIS[@]}" --project="$PROJECT_ID"

# --- Presupuesto de alerta ---
# Un presupuesto solo avisa; no detiene el gasto. Los avisos llegan a los administradores de facturación.
# La API de presupuestos exige un proyecto que pague la cuota de la llamada: se usa este mismo
# proyecto (--billing-project), que acaba de habilitar billingbudgets.googleapis.com, para no
# depender del proyecto activo de gcloud, que pertenece a otras sesiones.
info "Presupuesto de alerta"
if gcloud billing budgets list --billing-account="$BILLING_ACCOUNT" --billing-project="$PROJECT_ID" \
     --format='value(displayName)' 2>/dev/null \
     | grep -Fxq "$NOMBRE_PRESUPUESTO"; then
  echo "Ya existe."
elif gcloud billing budgets create \
       --billing-account="$BILLING_ACCOUNT" \
       --billing-project="$PROJECT_ID" \
       --display-name="$NOMBRE_PRESUPUESTO" \
       --budget-amount="$PRESUPUESTO" \
       --filter-projects="projects/$PROJECT_NUMBER" \
       --threshold-rule=percent=0.5 \
       --threshold-rule=percent=0.9 \
       --threshold-rule=percent=1.0 >/dev/null; then
  echo "Creado: $PRESUPUESTO con avisos al 50 %, 90 % y 100 %."
else
  echo "AVISO: no se pudo crear el presupuesto (permisos o moneda distinta de la cuenta)."
  echo "       Repita indicando la moneda de la cuenta, por ejemplo PRESUPUESTO=7BOB."
fi

info "Listo"
cat <<FIN
Proyecto:     $PROJECT_ID (número $PROJECT_NUMBER)
Facturación:  $BILLING_ACCOUNT
Región:       $REGION (no se creó ningún recurso)
Consola:      https://console.cloud.google.com/home/dashboard?project=$PROJECT_ID
FIN
