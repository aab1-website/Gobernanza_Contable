# API pública detrás de Firebase Hosting (fase 3, bloque 25). Decisión D-c (a) de Andrés: la
# reescritura de /v1/** de Hosting a Cloud Run exige que el servicio admita llamadas sin token de
# Google; la protección pasa a ser el token de ID de la persona (JWT verificado en el código), App
# Check, los límites de tasa, `max-instances` y el presupuesto de alerta.
#
# Está apagada por defecto: sin `-var api_publica=true` el servicio sigue privado y el recurso no
# existe. Se enciende después de verificar la reescritura en el canal de vista previa.
# Deshacer: `terraform apply` con `api_publica=false` (la API vuelve a privada en un minuto).
# Hallazgo esperado de Checkov o Trivy por el invocador `allUsers`: debe llevar una excepción en
# `.devsecops.yml` (seguridad.excepciones) con vencimiento a 90 días y aprobación del propietario.

variable "api_publica" {
  description = "Si es true, el servicio api de Cloud Run admite invocadores sin token de Google (allUsers). La identidad de la persona, App Check y los límites siguen exigiéndose en la API."
  type        = bool
  default     = false
}

resource "google_cloud_run_v2_service_iam_member" "api_publica" {
  count = var.api_publica ? 1 : 0

  project  = var.proyecto
  location = var.region
  name     = var.servicio_api
  role     = "roles/run.invoker"
  member   = "allUsers"
}
