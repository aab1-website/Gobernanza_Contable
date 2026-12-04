output "wif_provider" {
  description = "Valor para el secreto GCP_WIF_PROVIDER de GitHub (secreto de GitHub GCP_WIF_PROVIDER)."
  value       = google_iam_workload_identity_pool_provider.github.name
}

output "red" {
  description = "Red VPC del proyecto."
  value       = google_compute_network.principal.self_link
}

output "subred" {
  description = "Subred privada de la región."
  value       = google_compute_subnetwork.privada.self_link
}

output "instancia_postgres" {
  description = "Nombre de la VM de PostgreSQL."
  value       = google_compute_instance.postgres.name
}

output "cuenta_servicio_postgres" {
  description = "Cuenta de servicio de la VM de PostgreSQL."
  value       = google_service_account.postgres.email
}

output "deposito_respaldos" {
  description = "Depósito de los respaldos cifrados y del estado de vigilancia."
  value       = google_storage_bucket.respaldos.name
}

output "cuenta_servicio_deploy_staging" {
  description = "Cuenta de despliegue (secreto GCP_SA_DEPLOY_STAGING de GitHub)."
  value       = google_service_account.deploy_staging.email
}

output "cuenta_servicio_dast_staging" {
  description = "Cuenta del DAST (secreto GCP_SA_DAST_STAGING de GitHub): solo invoca el servicio api."
  value       = google_service_account.dast_staging.email
}

output "cuenta_servicio_api_runtime" {
  description = "Cuenta de ejecución del servicio api (variable CLOUD_RUN_SA_STAGING de GitHub)."
  value       = google_service_account.api_runtime.email
}

output "repositorio_imagenes" {
  description = "Repositorio de imágenes de las aplicaciones."
  value       = "${google_artifact_registry_repository.apps.location}-docker.pkg.dev/${var.proyecto}/${google_artifact_registry_repository.apps.repository_id}"
}

output "secreto_clave_api" {
  description = "Secreto con la contraseña del rol api de la base (versión 1)."
  value       = google_secret_manager_secret.clave_api.secret_id
}

output "ip_interna_postgres" {
  description = "IP interna de la VM de PostgreSQL (variable PGHOST_STAGING de GitHub)."
  value       = google_compute_address.postgres_interna.address
}

output "clave_api_identidad" {
  description = "Nombre del recurso de la clave de API del cliente web (el valor se lee con gcloud services api-keys get-key-string, sin mostrarlo en el registro)."
  value       = google_apikeys_key.identidad_web.name
}

output "firebase_web_app_id" {
  description = "Identificador de la app web de Firebase (público; variable del cliente)."
  value       = google_firebase_web_app.gc_web.app_id
}

output "recaptcha_site_key" {
  description = "Clave de sitio de reCAPTCHA Enterprise del cliente web (identificador público, no un secreto)."
  value       = google_recaptcha_enterprise_key.gc_web_appcheck.name
}
