#!/usr/bin/env bash
# Gobernanza Contable — depósito del estado de Terraform (fase 1, bloque 3).
#
# Crea, si no existe, el depósito de Cloud Storage que guarda el estado de infra/terraform/base:
# región us-east1 (nivel gratuito), acceso uniforme, bloqueo de acceso público y versiones de
# objetos (se conservan las 10 últimas versiones no actuales de cada archivo de estado).
#
# Queda fuera de Terraform a propósito: un `terraform destroy` no debe poder borrar su propio
# estado. Es idempotente y no cambia la configuración activa de gcloud (pasa siempre --project).
#
# Uso:   bash infra/gcp/crear-estado-terraform.sh
# Variables opcionales: PROJECT_ID (gobernanza-contable), REGION (us-east1),
#                       BUCKET (<PROJECT_ID>-tfstate).
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-gobernanza-contable}"
REGION="${REGION:-us-east1}"
BUCKET="${BUCKET:-${PROJECT_ID}-tfstate}"

info() { printf '\n== %s\n' "$*"; }
fallo() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

command -v gcloud >/dev/null || fallo "No se encontró gcloud en este equipo."
gcloud projects describe "$PROJECT_ID" --format='value(projectId)' >/dev/null \
  || fallo "No se puede leer el proyecto $PROJECT_ID con la sesión actual de gcloud."

if gcloud storage buckets describe "gs://$BUCKET" --project="$PROJECT_ID" --format='value(name)' >/dev/null 2>&1; then
  info "El depósito gs://$BUCKET ya existe; se reutiliza."
else
  info "Creando gs://$BUCKET en $REGION"
  gcloud storage buckets create "gs://$BUCKET" \
    --project="$PROJECT_ID" \
    --location="$REGION" \
    --default-storage-class=STANDARD \
    --uniform-bucket-level-access \
    --public-access-prevention
fi

info "Versiones de objetos, etiquetas y ciclo de vida"
REGLAS="$(mktemp)"
trap 'rm -f "$REGLAS"' EXIT
cat > "$REGLAS" <<'JSON'
{
  "rule": [
    { "action": { "type": "Delete" }, "condition": { "isLive": false, "numNewerVersions": 10 } }
  ]
}
JSON
gcloud storage buckets update "gs://$BUCKET" \
  --project="$PROJECT_ID" \
  --versioning \
  --uniform-bucket-level-access \
  --public-access-prevention \
  --update-labels=proyecto=gobernanza-contable,nivel=gratuito,uso=estado-terraform \
  --lifecycle-file="$REGLAS" >/dev/null

info "Listo"
gcloud storage buckets describe "gs://$BUCKET" --project="$PROJECT_ID" \
  --format='yaml(name,location,default_storage_class,uniform_bucket_level_access,public_access_prevention,versioning_enabled,labels,lifecycle_config)'
