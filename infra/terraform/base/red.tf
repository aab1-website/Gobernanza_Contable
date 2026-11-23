# Red propia del proyecto. Reemplaza a la red `default` (que admitía SSH y RDP desde
# cualquier origen y se borra con infra/gcp/borrar-red-default.sh).
#
# Entrada denegada: la regla gc-denegar-ingreso lo declara de forma explícita (además de la
# negación implícita de la VPC). La regla para administrar la VM por IAP llega con la VM
# (bloque 4). Las reglas de cortafuegos de VPC, las redes y las subredes no tienen costo.
resource "google_compute_network" "principal" {
  name                    = "gc-red"
  description             = "Red de Gobernanza Contable (gestionada con Terraform)"
  auto_create_subnetworks = false
  routing_mode            = "REGIONAL"
}

# Subred privada con acceso privado a las API de Google (sin costo): la VM sin IP externa
# podrá llegar a Cloud Storage y Secret Manager sin salir a internet.
#
# Sin registros de flujo: cuestan 0,25 USD por GiB y todavía no hay tráfico. Excepción
# CKV_GCP_26 registrada en .devsecops.yml, con vencimiento.
resource "google_compute_subnetwork" "privada" {
  name                     = "gc-${var.region}"
  description              = "Subred privada de ${var.region}"
  region                   = var.region
  network                  = google_compute_network.principal.id
  ip_cidr_range            = var.rango_subred
  private_ip_google_access = true
}

# Niega toda entrada con la prioridad más baja posible antes de la implícita: cualquier regla
# que se agregue para permitir algo debe tener prioridad menor que 65534.
resource "google_compute_firewall" "denegar_ingreso" {
  name        = "gc-denegar-ingreso"
  description = "Niega todo el tráfico entrante (explícito)"
  network     = google_compute_network.principal.id
  direction   = "INGRESS"
  priority    = 65534

  deny {
    protocol = "all"
  }

  source_ranges = ["0.0.0.0/0"]
}
