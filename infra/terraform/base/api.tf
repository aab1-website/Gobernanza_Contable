# API en Cloud Run (fase 1, bloque 5). Plan: GobernanzaContable_plan-bloque-5-api-cloud-run_2026-11-26.
# Costo esperado: unos 0,11 USD al mes (3 imágenes en Artifact Registry y una versión de Secret
# Manager); Cloud Run y la salida a la VPC caen en el nivel gratuito.
#
# El servicio de Cloud Run NO se crea aquí: lo crea y actualiza el despliegue (`gcloud run deploy`
# en .github/workflows/ci-multicloud.yml), por digest de imagen. Terraform gestiona lo que lo
# rodea: repositorio de imágenes, subred, cortafuegos, cuentas de servicio y permisos.

locals {
  # Los `sub` de los jobs sin Environment (rama main), en sus dos formatos.
  subs_main = {
    clasico   = local.subs_despliegue.clasico_main
    inmutable = local.subs_despliegue.inmutable_main
  }

  # Los dos formatos del `sub` (el clásico y el inmutable, como en identidad.tf) en los dos
  # contextos que pueden desplegar: la rama main (los jobs que construyen, firman y prueban) y el
  # Environment staging (el job que despliega). Nada más puede suplantar a deploy-staging.
  subs_despliegue = {
    clasico_main      = "repo:${var.github_organizacion}/${var.github_repositorio}:${var.github_contexto}"
    clasico_staging   = "repo:${var.github_organizacion}/${var.github_repositorio}:${var.github_contexto_staging}"
    inmutable_main    = "repo:${var.github_organizacion}@${var.github_organizacion_id}/${var.github_repositorio}@${var.github_repositorio_id}:${var.github_contexto}"
    inmutable_staging = "repo:${var.github_organizacion}@${var.github_organizacion_id}/${var.github_repositorio}@${var.github_repositorio_id}:${var.github_contexto_staging}"
  }
}

# Cloud Run y Artifact Registry ya están habilitadas (infra/gcp/crear-proyecto.sh); se declaran
# para que Terraform las conozca. NO se habilita containerscanning.googleapis.com: el escaneo de
# Artifact Analysis es de pago (la imagen se escanea con Trivy en el CI).
resource "google_project_service" "run" {
  service            = "run.googleapis.com"
  disable_on_destroy = false
}

resource "google_project_service" "artifactregistry" {
  service            = "artifactregistry.googleapis.com"
  disable_on_destroy = false
}

# --- Repositorio de imágenes --------------------------------------------------------------------

resource "google_artifact_registry_repository" "apps" {
  location      = var.region
  repository_id = "apps"
  format        = "DOCKER"
  description   = "Imágenes de las aplicaciones de Gobernanza Contable"

  # Una etiqueta (el SHA del commit) no puede reapuntarse a otra imagen.
  docker_config {
    immutable_tags = true
  }

  # Conserva las 6 versiones más recientes y borra el resto, para no salir de unos centavos al
  # mes. Cada publicación crea 2 versiones (la imagen y su firma de cosign): son las 3 últimas
  # publicaciones, así que un retroceso a la anterior sigue siendo posible.
  cleanup_policy_dry_run = false

  cleanup_policies {
    id     = "conservar-recientes"
    action = "KEEP"

    most_recent_versions {
      keep_count = 6
    }
  }

  cleanup_policies {
    id     = "borrar-el-resto"
    action = "DELETE"

    condition {
      tag_state = "ANY"
    }
  }

  depends_on = [google_project_service.artifactregistry]
}

# --- Salida de Cloud Run a la VPC (Direct VPC egress, sin conector) -----------------------------

# Subred dedicada: Cloud Run toma de ella las IP de sus instancias (/26 es el mínimo admitido).
# Solo IPv4: Direct VPC egress funciona con subredes IPv4 (la doble pila es opcional). Sin
# registros de flujo, igual que gc-us-east1: la excepción CKV_GCP_26 de .devsecops.yml cubre el
# control por identificador.
resource "google_compute_subnetwork" "run" {
  name                     = "gc-${var.region}-run"
  description              = "Direct VPC egress de Cloud Run hacia la VM de PostgreSQL"
  region                   = var.region
  network                  = google_compute_network.principal.id
  ip_cidr_range            = var.rango_subred_run
  private_ip_google_access = true
  stack_type               = "IPV4_ONLY"
}

# La única entrada nueva a la VM: PostgreSQL desde la subred de Cloud Run y solo hacia la cuenta de
# servicio de la VM. pg_hba (infra/vm/arranque.sh) restringe además a un rol, una base y TLS.
resource "google_compute_firewall" "permitir_run_postgres" {
  name                    = "gc-permitir-run-postgres"
  description             = "PostgreSQL (5432) desde la subred de Cloud Run hacia la VM"
  network                 = google_compute_network.principal.id
  direction               = "INGRESS"
  priority                = 1000
  source_ranges           = [var.rango_subred_run]
  target_service_accounts = [google_service_account.postgres.email]

  allow {
    protocol = "tcp"
    ports    = ["5432"]
  }
}

# --- Contraseña del rol «api» de la base --------------------------------------------------------

# Solo el contenedor: la versión 1 (la contraseña) la genera la VM en su arranque y nunca pasa por
# Terraform, así que no queda en el estado. Mismo patrón que gc-clave-respaldo.
resource "google_secret_manager_secret" "clave_api" {
  secret_id           = "gc-clave-api"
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

# La VM lee la versión 1 si existe y la crea si no (sin secretmanager.secrets.get, como en el
# bloque 4). Todo el sistema usa siempre la versión 1.
resource "google_secret_manager_secret_iam_member" "postgres_acceso_api" {
  secret_id = google_secret_manager_secret.clave_api.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.postgres.email}"
}

resource "google_secret_manager_secret_iam_member" "postgres_versiones_api" {
  secret_id = google_secret_manager_secret.clave_api.id
  role      = "roles/secretmanager.secretVersionAdder"
  member    = "serviceAccount:${google_service_account.postgres.email}"
}

# --- Cuentas de servicio ------------------------------------------------------------------------

# Identidad del servicio en ejecución: solo lee la contraseña de la base. Sin roles de proyecto.
resource "google_service_account" "api_runtime" {
  account_id   = "api-runtime"
  display_name = "API de Gobernanza Contable en Cloud Run"
  description  = "Ejecuta el servicio api; solo lee la contraseña del rol api de la base"
}

resource "google_secret_manager_secret_iam_member" "api_runtime_acceso" {
  secret_id = google_secret_manager_secret.clave_api.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api_runtime.email}"
}

# Identidad del despliegue: la asumen los workflows de GitHub por identidad federada (sin claves).
resource "google_service_account" "deploy_staging" {
  account_id   = "deploy-staging"
  display_name = "Despliegue de la API a staging (GitHub Actions)"
  description  = "Publica imágenes y despliega el servicio api; no lo invoca (eso lo hace dast-staging)"
}

# run.developer: crea y actualiza servicios, pero no toca su IAM (no es run.admin). A nivel de
# proyecto porque el servicio aún no existe en Terraform y lo crea el despliegue; no se acota con una
# condición para no depender de un recurso que aún no existe.
resource "google_project_iam_member" "deploy_staging_run" {
  project = var.proyecto
  role    = "roles/run.developer"
  member  = "serviceAccount:${google_service_account.deploy_staging.email}"
}

# Publica imágenes solo en el repositorio apps (el rol incluye leerlas, para `cosign verify`).
resource "google_artifact_registry_repository_iam_member" "deploy_staging_imagenes" {
  project    = var.proyecto
  location   = google_artifact_registry_repository.apps.location
  repository = google_artifact_registry_repository.apps.name
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.deploy_staging.email}"
}

# Puede desplegar el servicio «como» api-runtime, y solo ese.
resource "google_service_account_iam_member" "deploy_staging_actua_como_runtime" {
  service_account_id = google_service_account.api_runtime.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.deploy_staging.email}"
}

# Cuenta del DAST (prueba de humo y ZAP): la que presenta el id_token ante el servicio privado.
# Solo puede invocar el servicio api; no despliega ni lee nada más (estándar CR-03: SA de DAST
# propia con únicamente run.invoker).
resource "google_service_account" "dast_staging" {
  account_id   = "dast-staging"
  display_name = "Prueba de humo y ZAP contra staging (GitHub Actions)"
  description  = "Solo invoca el servicio api de Cloud Run con un token de identidad"
}

# El servicio no existe en Terraform, así que el rol va a nivel de proyecto, acotado por una
# condición al servicio api (cualquier proyecto/ubicación termina igual, por eso se compara el
# final del nombre del recurso). Alternativa descartada: que el despliegue conceda el rol con
# `gcloud run services add-iam-policy-binding`, que exigiría run.admin (setIamPolicy).
resource "google_project_iam_member" "dast_staging_invoca" {
  project = var.proyecto
  role    = "roles/run.invoker"
  member  = "serviceAccount:${google_service_account.dast_staging.email}"

  condition {
    title       = "solo-servicio-api"
    description = "Invoca únicamente el servicio de Cloud Run ${var.servicio_api} de ${var.region}"
    expression  = "resource.type == \"run.googleapis.com/Service\" && resource.name.endsWith(\"/locations/${var.region}/services/${var.servicio_api}\")"
  }
}

# El job de humo y ZAP no usa Environment: su `sub` es el de main, en los dos formatos.
resource "google_service_account_iam_member" "dast_staging_federada" {
  for_each = local.subs_main

  service_account_id = google_service_account.dast_staging.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principal://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/subject/${each.value}"
}

# Los workflows de GitHub asumen deploy-staging por identidad federada. Se otorga a los dos
# formatos del `sub` en main y en el Environment staging, y no a todo el repositorio: otra rama o
# un pull request no pueden suplantar la cuenta (mismo patrón que `vigilancia` en base_datos.tf).
resource "google_service_account_iam_member" "deploy_staging_federada" {
  for_each = local.subs_despliegue

  service_account_id = google_service_account.deploy_staging.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principal://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/subject/${each.value}"
}
