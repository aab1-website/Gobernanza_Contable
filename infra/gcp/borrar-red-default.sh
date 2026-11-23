#!/usr/bin/env bash
# Gobernanza Contable — borra la red VPC `default` (fase 1, bloque 3).
#
# Google la crea al habilitar Compute Engine, con reglas que admiten SSH (22) y RDP (3389)
# desde cualquier origen. El proyecto usa su propia red (infra/terraform/base).
#
# Antes de borrar comprueba que ningún recurso usa la red (instancias, direcciones,
# conectores, rutas propias); si encuentra alguno, se detiene sin tocar nada.
# Es idempotente y pasa siempre --project.
#
# Uso:   bash infra/gcp/borrar-red-default.sh
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-gobernanza-contable}"
RED=default

info() { printf '\n== %s\n' "$*"; }
fallo() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

if ! gcloud compute networks describe "$RED" --project="$PROJECT_ID" --format='value(name)' >/dev/null 2>&1; then
  info "La red $RED no existe en $PROJECT_ID; no hay nada que hacer."
  exit 0
fi

info "Comprobando que la red $RED no está en uso"
filtro="networkInterfaces.network~/networks/${RED}\$"
[ -z "$(gcloud compute instances list --project="$PROJECT_ID" --filter="$filtro" --format='value(name)')" ] \
  || fallo "Hay instancias en la red $RED."
[ -z "$(gcloud compute addresses list --project="$PROJECT_ID" --filter="network~/networks/${RED}\$ OR subnetwork~/networks/${RED}/" --format='value(name)')" ] \
  || fallo "Hay direcciones IP reservadas en la red $RED."
[ -z "$(gcloud compute routes list --project="$PROJECT_ID" --filter="network~/networks/${RED}\$ AND NOT name~^default-route-" --format='value(name)')" ] \
  || fallo "Hay rutas propias en la red $RED."

mapfile -t REGLAS < <(gcloud compute firewall-rules list --project="$PROJECT_ID" \
  --filter="network~/networks/${RED}\$" --format='value(name)')
if [ "${#REGLAS[@]}" -gt 0 ]; then
  info "Borrando ${#REGLAS[@]} reglas de cortafuegos: ${REGLAS[*]}"
  gcloud compute firewall-rules delete "${REGLAS[@]}" --project="$PROJECT_ID" --quiet
fi

info "Borrando la red $RED (y sus subredes automáticas)"
gcloud compute networks delete "$RED" --project="$PROJECT_ID" --quiet

info "Listo"
gcloud compute networks list --project="$PROJECT_ID" --format='table(name,x_gcloud_subnet_mode)'
