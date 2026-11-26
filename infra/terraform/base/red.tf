# Red propia del proyecto. Reemplaza a la red `default` (que admitía SSH y RDP desde
# cualquier origen y se borra con infra/gcp/borrar-red-default.sh).
#
# Entrada denegada en IPv4 (gc-denegar-ingreso) y en IPv6 (gc-denegar-ingreso-v6), de forma
# explícita además de la negación implícita de la VPC. Una regla no puede mezclar rangos IPv4 e
# IPv6, por eso son dos. La única entrada permitida es SSH desde el rango de IAP hacia la cuenta
# de servicio de la VM (gc-permitir-iap-ssh). La salida IPv6 queda limitada a web (80 y 443). Las reglas de cortafuegos de VPC, las redes y las
# subredes no tienen costo.
resource "google_compute_network" "principal" {
  name                    = "gc-red"
  description             = "Red de Gobernanza Contable (gestionada con Terraform)"
  auto_create_subnetworks = false
  routing_mode            = "REGIONAL"
}

# Subred privada de doble pila con acceso privado a las API de Google (sin costo): la VM sin IPv4
# externa llega a Cloud Storage y Secret Manager sin salir a internet. La IPv6 externa es solo de
# salida (las reglas niegan toda entrada) y permite instalar las actualizaciones de seguridad sin
# Cloud NAT; Google no cobra por los intervalos IPv6 externos de las VM.
#
# Sin registros de flujo: cuestan 0,25 USD por GiB y el tráfico es solo la salida web de la VM. Excepción
# CKV_GCP_26 registrada en .devsecops.yml, con vencimiento.
resource "google_compute_subnetwork" "privada" {
  name                     = "gc-${var.region}"
  description              = "Subred privada de ${var.region}"
  region                   = var.region
  network                  = google_compute_network.principal.id
  ip_cidr_range            = var.rango_subred
  private_ip_google_access = true
  stack_type               = "IPV4_IPV6"
  ipv6_access_type         = "EXTERNAL"

  # Acceso privado a las API de Google también por IPv6 (CKV_GCP_76); sin costo.
  private_ipv6_google_access = "ENABLE_OUTBOUND_VM_ACCESS_TO_GOOGLE"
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

# Igual que la anterior, para IPv6: una regla no puede mezclar rangos de ambas familias.
resource "google_compute_firewall" "denegar_ingreso_v6" {
  name        = "gc-denegar-ingreso-v6"
  description = "Niega todo el tráfico entrante por IPv6 (explícito)"
  network     = google_compute_network.principal.id
  direction   = "INGRESS"
  priority    = 65534

  deny {
    protocol = "all"
  }

  source_ranges = ["::/0"]
}

# Administración de la VM solo por el túnel de IAP (35.235.240.0/20) y solo hacia la cuenta de
# servicio de la VM. Quien entra debe, además, tener roles/iap.tunnelResourceAccessor y OS Login.
resource "google_compute_firewall" "permitir_iap_ssh" {
  name                    = "gc-permitir-iap-ssh"
  description             = "SSH desde el rango de IAP hacia la VM de PostgreSQL"
  network                 = google_compute_network.principal.id
  direction               = "INGRESS"
  priority                = 1000
  source_ranges           = ["35.235.240.0/20"]
  target_service_accounts = [google_service_account.postgres.email]

  allow {
    protocol = "tcp"
    ports    = ["22"]
  }
}

# Salida por IPv6 restringida: la VM solo necesita web (apt y las API de Google por 443). Todo lo
# demás hacia internet por IPv6 se niega con la prioridad más baja antes de la implícita.
resource "google_compute_firewall" "permitir_salida_v6_web" {
  name                    = "gc-permitir-salida-v6-web"
  description             = "Salida IPv6 de la VM de PostgreSQL solo a web (80 y 443)"
  network                 = google_compute_network.principal.id
  direction               = "EGRESS"
  priority                = 1000
  destination_ranges      = ["::/0"]
  target_service_accounts = [google_service_account.postgres.email]

  allow {
    protocol = "tcp"
    ports    = ["80", "443"]
  }
}

resource "google_compute_firewall" "denegar_salida_v6" {
  name               = "gc-denegar-salida-v6"
  description        = "Niega la salida IPv6 no permitida de forma explícita"
  network            = google_compute_network.principal.id
  direction          = "EGRESS"
  priority           = 65534
  destination_ranges = ["::/0"]

  deny {
    protocol = "all"
  }
}
