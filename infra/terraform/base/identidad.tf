# Identidad federada de GitHub Actions (estándar SeguridadGeneral,
# 01-seguridad/02-identidad-federada-oidc.md §1.2). Sin credenciales estáticas.
#
# El pool y el proveedor se crearon en el bloque 3 sin roles. Roles concedidos: lectura de estado/
# del depósito de respaldos para la vigilancia diaria (base_datos.tf, bloque 4) y la cuenta
# deploy-staging para desplegar la API (api.tf, bloque 5). IAM y STS no tienen costo.

resource "google_project_service" "sts" {
  service            = "sts.googleapis.com"
  disable_on_destroy = false
}

resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "github"
  display_name              = "GitHub Actions"
  description               = "Identidad federada para los workflows de ${var.github_organizacion}/${var.github_repositorio}"

  depends_on = [google_project_service.sts]
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github"
  display_name                       = "GitHub OIDC"

  # Mismo mapeo que setup-oidc-gcp.sh. `attribute.repository` conserva el formato
  # dueño/nombre aunque el `sub` de GitHub haya pasado al formato inmutable.
  attribute_mapping = {
    "google.subject"             = "assertion.sub"
    "attribute.actor"            = "assertion.actor"
    "attribute.repository"       = "assertion.repository"
    "attribute.repository_owner" = "assertion.repository_owner"
    "attribute.repository_id"    = "assertion.repository_id"
    "attribute.environment"      = "assertion.environment"
  }

  # Regla de oro del estándar (02-identidad-federada-oidc.md §0.3): dueño, repositorio y
  # contexto. Dueño y repositorio por sus IDs numéricos; contexto, solo la rama main y el
  # Environment staging (el bloque 5 agregó este último para el job de despliegue; en GitHub el
  # Environment solo admite despliegues desde main). El `sub` se acepta en sus dos formatos
  # (§0.2): el clásico va primero porque es el que reconoce Checkov (CKV_GCP_125); este
  # repositorio, creado el 2026-11-20, emite el inmutable (dueño@ID/repositorio@ID). Son 4 `sub`
  # exactos, sin comodines, y además `assertion.ref` debe ser la rama main: un pull request (`refs/pull/...`) o cualquier otra rama no entra, ni siquiera con un Environment que admitiera su rama.
  attribute_condition = "assertion.repository_owner_id == '${var.github_organizacion_id}' && assertion.repository_id == '${var.github_repositorio_id}' && assertion.ref == 'refs/heads/main' && (assertion.sub == 'repo:${var.github_organizacion}/${var.github_repositorio}:${var.github_contexto}' || assertion.sub == 'repo:${var.github_organizacion}/${var.github_repositorio}:${var.github_contexto_staging}' || assertion.sub == 'repo:${var.github_organizacion}@${var.github_organizacion_id}/${var.github_repositorio}@${var.github_repositorio_id}:${var.github_contexto}' || assertion.sub == 'repo:${var.github_organizacion}@${var.github_organizacion_id}/${var.github_repositorio}@${var.github_repositorio_id}:${var.github_contexto_staging}')"

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}
