terraform {
  required_version = ">= 1.13, < 2.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "8.12.0" # exacta; Dependabot propone las nuevas con 7 días de espera
    }
    # Solo para google_firebase_web_app, que no existe en el proveedor GA (comprobado con
    # `terraform providers schema` en 8.12.0). Misma versión exacta que `google`.
    google-beta = {
      source  = "hashicorp/google-beta"
      version = "8.12.0"
    }
  }

  # El depósito lo crea infra/gcp/crear-estado-terraform.sh (fuera de Terraform, para que un
  # destroy no pueda borrar su propio estado). Se inicializa con:
  #   terraform init -backend-config="bucket=gobernanza-contable-tfstate"
  backend "gcs" {
    prefix = "base"
  }
}

provider "google" {
  project = var.proyecto
  region  = var.region

  default_labels = {
    proyecto = "gobernanza-contable"
    nivel    = "gratuito"
  }
}

provider "google-beta" {
  project = var.proyecto
  region  = var.region

  default_labels = {
    proyecto = "gobernanza-contable"
    nivel    = "gratuito"
  }
}
