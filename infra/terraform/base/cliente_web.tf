# Infraestructura del cliente web (fase 3, bloque 24): app web de Firebase, App Check con reCAPTCHA
# Enterprise y el permiso de despliegue a Firebase Hosting. Decisiones de Andrés (2026-12-03):
# D-c (a) Hosting con reescritura de /v1/** a Cloud Run y D-c2 (a) App Check en observación 7 días
# y después exigido (la exigencia es del bloque 25, no de este archivo).
#
# Comprobaciones previas de solo lectura (2026-12-03): el proyecto ya es un proyecto de Firebase
# (GET firebase.googleapis.com/v1beta1/projects/gobernanza-contable, estado ACTIVE) y el sitio
# por defecto de Hosting ya existe (GET firebasehosting.googleapis.com/v1beta1/projects/
# gobernanza-contable/sites devuelve `gobernanza-contable`, DEFAULT_SITE, https://gobernanza-contable.web.app),
# por eso no se declara `google_firebase_hosting_site`.
#
# Costo: 0 USD. reCAPTCHA Enterprise: 10.000 evaluaciones al mes gratis; de 10.001 a 100.000, 8 USD
# fijos (consultado el 2026-12-03). Con tokens de 1 h son unas 880 evaluaciones al mes.
# Deshacer: `terraform apply` sin estos recursos.

resource "google_project_service" "firebaseappcheck" {
  service            = "firebaseappcheck.googleapis.com"
  disable_on_destroy = false
}

resource "google_project_service" "recaptchaenterprise" {
  service            = "recaptchaenterprise.googleapis.com"
  disable_on_destroy = false
}

# App web de Firebase. Solo existe en el proveedor google-beta (ver versions.tf). `api_key_id` la
# asocia a la clave restringida de identidad_personas.tf: sin él, Firebase crearía o reutilizaría
# una clave sin restricciones.
resource "google_firebase_web_app" "gc_web" {
  provider     = google-beta
  project      = var.proyecto
  display_name = "Gobernanza Contable (web)"
  api_key_id   = google_apikeys_key.identidad_web.uid
}

# Clave de reCAPTCHA Enterprise para web, por puntaje (sin desafío visible). Los dominios son los
# del sitio de Hosting; sus subdominios quedan permitidos. `localhost` se quitó al pasar App Check
# a `exigir` (paso 10 de la fase 3).
resource "google_recaptcha_enterprise_key" "gc_web_appcheck" {
  display_name = "gc-web-appcheck"
  project      = var.proyecto

  web_settings {
    integration_type  = "SCORE"
    allow_all_domains = false
    allowed_domains = [
      "${var.proyecto}.web.app",
      "${var.proyecto}.firebaseapp.com",
    ]
  }

  depends_on = [google_project_service.recaptchaenterprise]
}

# App Check con reCAPTCHA Enterprise para la app web. `site_key` es el identificador de la clave
# (`id` de la clave de reCAPTCHA), no su secreto: no hay secreto en este flujo.
resource "google_firebase_app_check_recaptcha_enterprise_config" "gc_web" {
  project   = var.proyecto
  app_id    = google_firebase_web_app.gc_web.app_id
  site_key  = google_recaptcha_enterprise_key.gc_web_appcheck.name
  token_ttl = "3600s"

  depends_on = [google_project_service.firebaseappcheck]
}

# AMPLÍA IAM (aprobación de Andrés en el PR). Justificación: el despliegue del cliente al sitio de
# Firebase Hosting (`firebase deploy --only hosting`, bloque 25) crea versiones, sube archivos y las
# publica, y ningún rol predefinido más estrecho cubre esas acciones en el sitio por defecto. Alcance: el
# proyecto, porque Hosting no admite IAM por sitio con un rol predefinido. Riesgo acotado: la
# cuenta solo la asumen los workflows del Environment `staging` por identidad federada (api.tf), y
# no concede acceso a datos, a Cloud Run ni a IAM. Deshacer: borrar este recurso.
resource "google_project_iam_member" "deploy_staging_hosting" {
  project = var.proyecto
  role    = "roles/firebasehosting.admin"
  member  = "serviceAccount:${google_service_account.deploy_staging.email}"
}
