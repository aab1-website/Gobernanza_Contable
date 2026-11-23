#!/usr/bin/env bash
# Gobernanza Contable — borra la red VPC `default` (fase 1, bloque 3).
#
# Google la crea al habilitar Compute Engine, con reglas que admiten SSH (22) y RDP (3389)
# desde cualquier origen. El proyecto usa su propia red (infra/terraform/base).
#
# Antes de borrar nada comprueba que el proyecto es el de Gobernanza Contable (por su número)
# y que ningún recurso usa la red: instancias, direcciones IP, reglas de reenvío, routers
# (Cloud NAT), peerings, conectores de Serverless VPC Access y rutas propias. Si encuentra
# alguno, se detiene sin tocar nada. Es idempotente y pasa siempre --project.
#
# Uso:   bash infra/gcp/borrar-red-default.sh
# Variables: GC_PROYECTO (gobernanza-contable) y GC_NUMERO (1062033118366). Nombres propios,
# para que un PROJECT_ID exportado en la sesión no lo dirija a otro proyecto.
set -euo pipefail

GC_PROYECTO="${GC_PROYECTO:-gobernanza-contable}"
GC_NUMERO="${GC_NUMERO:-1062033118366}"
RED=default

info() { printf '\n== %s\n' "$*"; }
fallo() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
# revisar DESCRIPCIÓN COMANDO…: corre una consulta de solo lectura y se detiene si falla
# (un filtro inválido no debe pasar por «vacío») o si devuelve algo.
revisar() {
  local desc="$1" salida
  shift
  salida="$("$@")" || fallo "No se pudo comprobar: $desc."
  [ -z "$salida" ] || fallo "$desc: $salida"
}

numero="$(gcloud projects describe "$GC_PROYECTO" --format='value(projectNumber)')"
[ "$numero" = "$GC_NUMERO" ] || fallo "El proyecto $GC_PROYECTO tiene el número '$numero', no $GC_NUMERO."

if ! gcloud compute networks describe "$RED" --project="$GC_PROYECTO" --format='value(name)' >/dev/null 2>&1; then
  info "La red $RED no existe en $GC_PROYECTO; no hay nada que hacer."
  exit 0
fi

info "Comprobando que la red $RED no está en uso (nada se borra hasta pasar todas)"
en_red="network~/networks/${RED}\$"
en_subred="subnetwork~/subnetworks/${RED}\$"
revisar "Instancias en la red" gcloud compute instances list --project="$GC_PROYECTO" \
  --filter="networkInterfaces.network~/networks/${RED}\$" --format='value(name)'
revisar "Direcciones IP en la red" gcloud compute addresses list --project="$GC_PROYECTO" \
  --filter="$en_red OR $en_subred" --format='value(name)'
revisar "Reglas de reenvío en la red" gcloud compute forwarding-rules list --project="$GC_PROYECTO" \
  --filter="$en_red OR $en_subred" --format='value(name)'
revisar "Routers (Cloud NAT) en la red" gcloud compute routers list --project="$GC_PROYECTO" \
  --filter="$en_red" --format='value(name)'
revisar "Peerings de la red" gcloud compute networks describe "$RED" --project="$GC_PROYECTO" \
  --format='value(peerings[].name)'
revisar "Rutas propias en la red" gcloud compute routes list --project="$GC_PROYECTO" \
  --filter="$en_red AND NOT name~^default-route-" --format='value(name)'
servicios="$(gcloud services list --enabled --project="$GC_PROYECTO" --format='value(config.name)')" \
  || fallo "No se pudo comprobar: servicios habilitados."
if grep -qx vpcaccess.googleapis.com <<< "$servicios"; then
  fallo "Serverless VPC Access está habilitado: revise sus conectores antes de borrar la red."
fi

mapfile -t REGLAS < <(gcloud compute firewall-rules list --project="$GC_PROYECTO" \
  --filter="$en_red" --format='value(name)')
if [ "${#REGLAS[@]}" -gt 0 ]; then
  info "Borrando ${#REGLAS[@]} reglas de cortafuegos: ${REGLAS[*]}"
  gcloud compute firewall-rules delete "${REGLAS[@]}" --project="$GC_PROYECTO" --quiet
fi

info "Borrando la red $RED (y sus subredes automáticas)"
gcloud compute networks delete "$RED" --project="$GC_PROYECTO" --quiet

info "Listo"
gcloud compute networks list --project="$GC_PROYECTO" --format='table(name,x_gcloud_subnet_mode)'
