# Identidad de las personas (fase 1, bloque 6): Identity Platform (Firebase Authentication con
# Identity Platform), con alta solo por invitación, verificación en dos pasos con aplicación de
# códigos (TOTP) y sin SMS (se cobran). Plan: Referencia del bloque 6 en docs/ y CLAUDE.md.
#
# Lo que el proveedor 8.11 no cubre lo fija infra/gcp/configurar-identidad.sh con la API de
# administración: la política de contraseñas, la protección contra la enumeración de correos y el
# proveedor de Google (su secreto de cliente no debe pasar por Terraform ni quedar en el estado).
# Nada de lo de aquí usa claves ni secretos.

resource "google_project_service" "identitytoolkit" {
  service            = "identitytoolkit.googleapis.com"
  disable_on_destroy = false
}

resource "google_project_service" "apikeys" {
  service            = "apikeys.googleapis.com"
  disable_on_destroy = false
}

# Un proyecto de Google Cloud solo puede tener una configuración de Identity Platform. Crearla la
# inicializa (hoy la consulta devuelve 404); destruirla no la «desinicializa».
resource "google_identity_platform_config" "default" {
  project = var.proyecto

  sign_in {
    # Una persona, una cuenta: el mismo correo no puede registrarse con dos proveedores.
    allow_duplicate_emails = false

    email {
      enabled           = true
      password_required = true
    }

    # Sin teléfono (los SMS cuestan) ni anónimo: se declaran apagados, no se dejan al valor por
    # defecto, para que un cambio manual en la consola aparezca como diferencia en el plan.
    phone_number {
      enabled = false
    }

    anonymous {
      enabled = false
    }
  }

  # Alta solo por invitación (la crea un administrador con la API de administración): el cliente
  # no puede registrarse ni borrar su cuenta. Con Google también: una cuenta de Google no dada de
  # alta no crea persona, y sin fila activa en `usuario` la API responde 401.
  client {
    permissions {
      disabled_user_signup   = true
      disabled_user_deletion = true
    }
  }

  # TOTP habilitado, no obligatorio todavía: exigirlo para aprobar llega con las aprobaciones
  # (fases 2 y 3), cuando la API lea `firebase.sign_in_second_factor` del token. Sin proveedor de
  # teléfono: los SMS cuestan (Bolivia, 0,14 USD cada uno).
  mfa {
    state = "ENABLED"

    provider_configs {
      state = "ENABLED"

      totp_provider_config {
        adjacent_intervals = 5
      }
    }
  }

  # Sin `sms_region_config`: la API no guarda una lista de permitidos vacía (devuelve `{}`), así que
  # declararla deja una diferencia perpetua en cada plan (comprobado al aplicar, 2026-11-27). Ningún
  # SMS puede salir igual: el proveedor de teléfono está apagado (`phone_number`) y el único segundo
  # factor habilitado es TOTP (`mfa.provider_configs`); los dos están declarados aquí, de modo que
  # encender cualquiera de ellos desde la consola aparece como deriva en el plan.

  # El dominio de Firebase para el inicio de sesión con Google (URI de redirección
  # https://<proyecto>.firebaseapp.com/__/auth/handler) y `<proyecto>.web.app`, el sitio de Firebase
  # Hosting (bloque 24). `localhost` se quitó al pasar App Check a `exigir` (paso 10 de la fase 3):
  # el desarrollo local usa la identidad de prueba (VITE_IDENTIDAD=prueba), sin Identity Platform.
  authorized_domains = ["${var.proyecto}.firebaseapp.com", "${var.proyecto}.web.app"]

  # Cada inicio de sesión queda en Cloud Logging (dentro de los 50 GiB gratuitos).
  monitoring {
    request_logging {
      enabled = true
    }
  }

  depends_on = [google_project_service.identitytoolkit]
}

# Clave de API del cliente web. Es un identificador público (el navegador la envía), no una
# credencial: se restringe a las API que usa el inicio de sesión. En GitHub va como secreto
# (IDP_API_KEY) para que no aparezca en los registros del CI.
resource "google_apikeys_key" "identidad_web" {
  # Rotada el 2026-12-10 (antes «gc-identidad-web»): la clave anterior quedó visible en registros del
  # CI. El identificador cambia porque una clave borrada no libera su nombre; el nombre visible se
  # mantiene, porque los guiones buscan la clave por él.
  name         = "gc-identidad-web-2"
  display_name = "gc-identidad-web"
  project      = var.proyecto

  restrictions {
    api_targets {
      service = "identitytoolkit.googleapis.com"
    }
    api_targets {
      service = "securetoken.googleapis.com"
    }
    # El SDK de App Check intercambia el token de reCAPTCHA Enterprise por uno de App Check con
    # POST firebaseappcheck.googleapis.com/v1/projects/*/apps/*:exchangeRecaptchaEnterpriseToken y
    # esta misma clave (la de la app web). Confirmado en código oficial: firebase-js-sdk,
    # packages/app-check/src/client.ts:135 (usa ?key=apiKey contra content-firebaseappcheck.googleapis.com).
    api_targets {
      service = "firebaseappcheck.googleapis.com"
    }

    # Restricción por dominio, apagada hasta que los llamadores del CI envíen `Referer` (plan de la
    # fase 3, sección 7, paso 11). Con `var.clave_web_con_referentes = false` no se declara el
    # bloque y la clave queda como hasta ahora.
    dynamic "browser_key_restrictions" {
      for_each = var.clave_web_con_referentes ? [1] : []
      content {
        allowed_referrers = [
          "https://${var.proyecto}.web.app/*",
          "https://${var.proyecto}.firebaseapp.com/*",
          "http://localhost:5173/*",
        ]
      }
    }
  }

  depends_on = [google_project_service.apikeys]
}

# --- Endurecimiento: la cuenta de Compute por defecto no necesita `editor` ---------------------------
# Identity Platform no permite desactivar los tokens personalizados: quien pueda firmar como una
# cuenta de servicio del proyecto podría acuñar el token de cualquier persona. Esta cuenta lo
# tiene todo (`roles/editor` sobre el proyecto) y nada la usa: la VM y Cloud Run tienen cuentas
# propias. No la creó Terraform, sino Google al habilitar Compute; por eso no se puede declarar
# con `google_project_iam_member` (se crearía una concesión que ya existe fuera del estado) y se
# usa `google_project_iam_member_remove`, que solo retira ese rol. Deshacer: volver a conceder
# `roles/editor` con `gcloud projects add-iam-policy-binding`.
data "google_project" "actual" {
  project_id = var.proyecto
}

resource "google_project_iam_member_remove" "compute_sin_editor" {
  project = var.proyecto
  role    = "roles/editor"
  member  = "serviceAccount:${data.google_project.actual.number}-compute@developer.gserviceaccount.com"
}
