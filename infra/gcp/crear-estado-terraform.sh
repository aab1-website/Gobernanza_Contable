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
# Variables opcionales: GC_PROYECTO (gobernanza-contable), GC_NUMERO (1062033118366),
#                       GC_REGION (us-east1) y GC_DEPOSITO (<GC_PROYECTO>-tfstate). Nombres
#                       propios, para que un PROJECT_ID exportado en la sesión no lo dirija a
#                       otro proyecto. Antes de actuar comprueba el número del proyecto y que
#                       el depósito, si ya existe, pertenezca a este proyecto (los nombres de
#                       depósito son globales).
set -euo pipefail

GC_PROYECTO="${GC_PROYECTO:-gobernanza-contable}"
GC_NUMERO="${GC_NUMERO:-1062033118366}"
GC_REGION="${GC_REGION:-us-east1}"
GC_DEPOSITO="${GC_DEPOSITO:-${GC_PROYECTO}-tfstate}"

info() { printf '\n== %s\n' "$*"; }
fallo() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

command -v gcloud >/dev/null || fallo "No se encontró gcloud en este equipo."
numero="$(gcloud projects describe "$GC_PROYECTO" --format='value(projectNumber)')" \
  || fallo "No se puede leer el proyecto $GC_PROYECTO con la sesión actual de gcloud."
[ "$numero" = "$GC_NUMERO" ] || fallo "El proyecto $GC_PROYECTO tiene el número '$numero', no $GC_NUMERO."

propio="$(gcloud storage buckets list --project="$GC_PROYECTO" --filter="name=$GC_DEPOSITO" --format='value(name)')"
if [ -n "$propio" ]; then
  info "El depósito gs://$GC_DEPOSITO ya existe en $GC_PROYECTO; se reutiliza."
elif gcloud storage buckets describe "gs://$GC_DEPOSITO" --format='value(name)' >/dev/null 2>&1; then
  fallo "gs://$GC_DEPOSITO existe pero no pertenece a $GC_PROYECTO; elija otro nombre con GC_DEPOSITO."
else
  info "Creando gs://$GC_DEPOSITO en $GC_REGION"
  gcloud storage buckets create "gs://$GC_DEPOSITO" \
    --project="$GC_PROYECTO" \
    --location="$GC_REGION" \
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
gcloud storage buckets update "gs://$GC_DEPOSITO" \
  --project="$GC_PROYECTO" \
  --versioning \
  --uniform-bucket-level-access \
  --public-access-prevention \
  --update-labels=proyecto=gobernanza-contable,nivel=gratuito,uso=estado-terraform \
  --lifecycle-file="$REGLAS" >/dev/null

info "Listo"
gcloud storage buckets describe "gs://$GC_DEPOSITO" --project="$GC_PROYECTO" \
  --format='yaml(name,location,default_storage_class,uniform_bucket_level_access,public_access_prevention,versioning_enabled,labels,lifecycle_config)'
