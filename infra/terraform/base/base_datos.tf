# VM con PostgreSQL 16, depósito de respaldos cifrados y clave de cifrado (fase 1, bloque 4).
# Plan: GobernanzaContable_plan-bloque-4-vm-postgres-respaldo_2026-11-25. Costo esperado:
# VM, disco, IPv6 y depósito dentro del nivel gratuito; una versión de Secret Manager (~0,06 USD).
#
# Excepciones de Checkov registradas en .devsecops.yml, con vencimiento:
#   CKV_GCP_38: disco con clave del cliente (exige Cloud KMS, de pago); el disco va cifrado por
#               Google y los respaldos, con age antes de salir de la VM.
#   CKV_GCP_62: registro de acceso del depósito (exige otro depósito); la bitácora de auditoría
#               de Cloud Storage cubre los cambios de permisos sin costo, y los registros de
#               auditoría de acceso a datos (más abajo) caben en los 50 GiB gratuitos de Logging.

locals {
  prefijo_respaldos = "projects/_/buckets/${var.deposito_respaldos}/objects/respaldos/"

  # Prefijo del estado de vigilancia: lo único que la identidad federada puede leer y lo único
  # que la VM puede reemplazar. Los respaldos (respaldos/) son de solo creación para la VM.
  prefijo_estado = "projects/_/buckets/${var.deposito_respaldos}/objects/estado/"
}

resource "google_project_service" "iap" {
  service            = "iap.googleapis.com"
  disable_on_destroy = false
}

resource "google_project_service" "secretmanager" {
  service            = "secretmanager.googleapis.com"
  disable_on_destroy = false
}

resource "google_project_service" "oslogin" {
  service            = "oslogin.googleapis.com"
  disable_on_destroy = false
}

# --- Cuenta de servicio de la VM ---------------------------------------------------------------

resource "google_service_account" "postgres" {
  account_id   = "gc-postgres"
  display_name = "VM de PostgreSQL de Gobernanza Contable"
  description  = "Escribe respaldos y estado en el depósito, usa la clave de cifrado y registra en Cloud Logging"
}

resource "google_project_iam_member" "postgres_registros" {
  project = var.proyecto
  role    = "roles/logging.logWriter"
  member  = "serviceAccount:${google_service_account.postgres.email}"
}

# --- Depósito de respaldos ---------------------------------------------------------------------

resource "google_storage_bucket" "respaldos" {
  name                        = var.deposito_respaldos
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false

  versioning {
    enabled = true
  }

  lifecycle {
    prevent_destroy = true
  }

  # Los respaldos se conservan 35 días; el estado de vigilancia (estado/) no caduca.
  lifecycle_rule {
    condition {
      age            = 35
      matches_prefix = ["respaldos/"]
    }
    action {
      type = "Delete"
    }
  }

  lifecycle_rule {
    condition {
      days_since_noncurrent_time = 7
    }
    action {
      type = "Delete"
    }
  }
}

# La VM crea y lee respaldos, pero no puede borrarlos ni reemplazarlos.
resource "google_storage_bucket_iam_member" "postgres_lee" {
  bucket = google_storage_bucket.respaldos.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.postgres.email}"
}

resource "google_storage_bucket_iam_member" "postgres_crea" {
  bucket = google_storage_bucket.respaldos.name
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:${google_service_account.postgres.email}"

  condition {
    title       = "solo-respaldos"
    description = "Creación de objetos solo bajo respaldos/"
    expression  = "resource.name.startsWith(\"${local.prefijo_respaldos}\")"
  }
}

# Solo en estado/ puede reemplazar objetos (respaldo.json y restauracion.json).
resource "google_storage_bucket_iam_member" "postgres_estado" {
  bucket = google_storage_bucket.respaldos.name
  role   = "roles/storage.objectUser"
  member = "serviceAccount:${google_service_account.postgres.email}"

  condition {
    title       = "solo-estado"
    description = "Escritura y reemplazo solo bajo estado/"
    expression  = "resource.name.startsWith(\"${local.prefijo_estado}\")"
  }
}

# Primer rol de la identidad federada (ampliación aprobada por Andres el 2026-11-25): lectura
# de estado/ y listado (sin lectura) de respaldos/, solo para este repositorio desde main.
# Se otorga a los dos formatos del `sub` (el clásico y el inmutable, como en identidad.tf) y no
# a todo el repositorio, para que otra rama o un pull request no puedan leer. No puede leer los
# respaldos: la condición solo admite listar el prefijo respaldos/.
locals {
  subs_vigilancia = {
    clasico   = "repo:${var.github_organizacion}/${var.github_repositorio}:${var.github_contexto}"
    inmutable = "repo:${var.github_organizacion}@${var.github_organizacion_id}/${var.github_repositorio}@${var.github_repositorio_id}:${var.github_contexto}"
  }
}

resource "google_storage_bucket_iam_member" "vigilancia" {
  for_each = local.subs_vigilancia

  bucket = google_storage_bucket.respaldos.name
  role   = "roles/storage.objectViewer"
  member = "principal://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/subject/${each.value}"

  condition {
    title       = "estado-y-listado"
    description = "Lee estado/ y solo lista respaldos/ (vigilancia de respaldos)"
    expression  = "resource.name.startsWith(\"${local.prefijo_estado}\") || (resource.type == \"storage.googleapis.com/Bucket\" && api.getAttribute(\"storage.googleapis.com/objectListPrefix\", \"\").startsWith(\"respaldos/\"))"
  }
}

# Registros de auditoría de acceso a datos: quién lee o escribe el depósito y quién lee la clave.
# Dentro de los 50 GiB gratuitos de Cloud Logging con este volumen. Es el control compensatorio
# de las excepciones sobre el registro de acceso del depósito (CKV_GCP_62 y equivalentes).
resource "google_project_iam_audit_config" "almacenamiento" {
  project = var.proyecto
  service = "storage.googleapis.com"

  audit_log_config {
    log_type = "ADMIN_READ"
  }

  audit_log_config {
    log_type = "DATA_READ"
  }

  audit_log_config {
    log_type = "DATA_WRITE"
  }
}

resource "google_project_iam_audit_config" "secretos" {
  project = var.proyecto
  service = "secretmanager.googleapis.com"

  audit_log_config {
    log_type = "ADMIN_READ"
  }

  audit_log_config {
    log_type = "DATA_READ"
  }

  # Quién agrega versiones: la VM (versión 1 de cada secreto) y nadie más (GCP-0079).
  audit_log_config {
    log_type = "DATA_WRITE"
  }
}

# --- Clave de cifrado de los respaldos ---------------------------------------------------------

# Solo el contenedor: la versión (clave privada de age) la genera la VM en su primer arranque y
# nunca pasa por Terraform, así que no queda en el estado.
resource "google_secret_manager_secret" "clave_respaldo" {
  secret_id           = "gc-clave-respaldo"
  deletion_protection = true

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  lifecycle {
    prevent_destroy = true
  }

  depends_on = [google_project_service.secretmanager]
}

resource "google_secret_manager_secret_iam_member" "postgres_acceso" {
  secret_id = google_secret_manager_secret.clave_respaldo.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.postgres.email}"
}

# La VM puede agregar versiones porque crea la 1 en su primer arranque. Todo el sistema usa
# siempre la versión 1: una versión agregada después (por error o por abuso) nunca se utiliza.
resource "google_secret_manager_secret_iam_member" "postgres_versiones" {
  secret_id = google_secret_manager_secret.clave_respaldo.id
  role      = "roles/secretmanager.secretVersionAdder"
  member    = "serviceAccount:${google_service_account.postgres.email}"
}

# --- VM ----------------------------------------------------------------------------------------

# Reserva la IP interna que la VM ya tiene (10.10.0.3), sin recrearla: la dirección pasa de
# efímera a reservada y `network_ip` de la VM no cambia, así que no hay reemplazo.
resource "google_compute_address" "postgres_interna" {
  name         = "gc-postgres-1-interna"
  description  = "IP interna de la VM de PostgreSQL (PGHOST de la API)"
  region       = var.region
  address_type = "INTERNAL"
  subnetwork   = google_compute_subnetwork.privada.id
  address      = var.ip_postgres
}

resource "google_compute_instance" "postgres" {
  name                = "gc-postgres-1"
  description         = "PostgreSQL 16 de Gobernanza Contable (sin IPv4 pública; IPv6 solo de salida)"
  machine_type        = var.tipo_maquina
  zone                = var.zona
  can_ip_forward      = false
  deletion_protection = true

  boot_disk {
    initialize_params {
      image = "ubuntu-os-cloud/ubuntu-minimal-2404-lts-amd64"
      size  = 30
      type  = "pd-standard"
    }
  }

  network_interface {
    subnetwork = google_compute_subnetwork.privada.id
    stack_type = "IPV4_IPV6"

    # IP interna reservada (la que ya tiene la VM): Cloud Run y el workflow la usan como PGHOST y
    # no debe cambiar si la VM se detiene o se recrea.
    network_ip = google_compute_address.postgres_interna.address

    # Sin access_config: la VM no tiene IPv4 pública.
    ipv6_access_config {
      network_tier = "PREMIUM"
    }
  }

  shielded_instance_config {
    enable_secure_boot          = true
    enable_vtpm                 = true
    enable_integrity_monitoring = true
  }

  service_account {
    email  = google_service_account.postgres.email
    scopes = ["cloud-platform"]
  }

  metadata = {
    enable-oslogin         = "TRUE"
    block-project-ssh-keys = "TRUE"
    serial-port-enable     = "FALSE"
    startup-script         = file("${path.module}/../../vm/arranque.sh")
    gc-respaldo            = file("${path.module}/../../vm/gc-respaldo.sh")
    gc-restauracion        = file("${path.module}/../../vm/gc-restauracion.sh")
    gc-deposito            = google_storage_bucket.respaldos.name
    gc-secreto             = google_secret_manager_secret.clave_respaldo.secret_id
    gc-proyecto            = var.proyecto
    gc-secreto-api         = google_secret_manager_secret.clave_api.secret_id
    gc-rango-run           = var.rango_subred_run
  }

  # La familia de imágenes avanza sola: sin esto cada imagen nueva reemplazaría la VM. Las
  # actualizaciones del sistema las instala unattended-upgrades.
  lifecycle {
    ignore_changes = [boot_disk[0].initialize_params[0].image]
  }

  depends_on = [
    google_project_service.oslogin,
    google_project_service.iap,
    google_storage_bucket_iam_member.postgres_lee,
    google_storage_bucket_iam_member.postgres_crea,
    google_storage_bucket_iam_member.postgres_estado,
    google_compute_firewall.permitir_salida_v6_web,
    google_secret_manager_secret_iam_member.postgres_acceso,
    google_secret_manager_secret_iam_member.postgres_versiones,
    google_secret_manager_secret_iam_member.postgres_acceso_api,
    google_secret_manager_secret_iam_member.postgres_versiones_api,
  ]
}
