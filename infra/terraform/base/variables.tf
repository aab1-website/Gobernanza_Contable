variable "proyecto" {
  description = "Identificador del proyecto de Google Cloud."
  type        = string
  default     = "gobernanza-contable"
}

variable "region" {
  description = "Región única del proyecto: us-east1 es la del nivel gratuito más cercana a Bolivia."
  type        = string
  default     = "us-east1"
}

variable "github_organizacion" {
  description = "Dueño en GitHub del repositorio que puede usar la identidad federada."
  type        = string
  default     = "aab1-website"
}

variable "github_repositorio" {
  description = "Nombre del único repositorio que puede intercambiar su token OIDC."
  type        = string
  default     = "Gobernanza_Contable"
}

# Identificadores numéricos: estables aunque se renombre el dueño o el repositorio
# (gh api repos/aab1-website/Gobernanza_Contable --jq '.owner.id, .id').
variable "github_organizacion_id" {
  description = "ID numérico del dueño en GitHub (claim repository_owner_id)."
  type        = string
  default     = "331311319"
}

variable "github_repositorio_id" {
  description = "ID numérico del repositorio en GitHub (claim repository_id)."
  type        = string
  default     = "1466017812"
}

variable "github_contexto" {
  description = "Contexto del claim sub de los jobs que se autentican sin Environment (rama main)."
  type        = string
  default     = "ref:refs/heads/main"
}

variable "github_contexto_staging" {
  description = "Contexto del claim sub del job que despliega con el Environment staging (restringido a main en GitHub)."
  type        = string
  default     = "environment:staging"
}

variable "rango_subred" {
  description = "Rango IPv4 de la subred privada de us-east1."
  type        = string
  default     = "10.10.0.0/24"
}

variable "rango_subred_run" {
  description = "Rango IPv4 de la subred de Direct VPC egress de Cloud Run (mínimo /26)."
  type        = string
  default     = "10.10.1.0/26"
}

variable "servicio_api" {
  description = "Nombre del servicio de Cloud Run que crea el despliegue (no existe en Terraform)."
  type        = string
  default     = "api"
}

variable "ip_postgres" {
  description = "IP interna reservada de la VM de PostgreSQL (la que ya tiene gc-postgres-1, en la subred privada)."
  type        = string
  default     = "10.10.0.3"
}

variable "zona" {
  description = "Zona de la VM de PostgreSQL (us-east1 es región del nivel gratuito)."
  type        = string
  default     = "us-east1-b"
}

variable "tipo_maquina" {
  description = "Tipo de máquina de la VM: e2-micro es el único del nivel gratuito."
  type        = string
  default     = "e2-micro"
}

variable "deposito_respaldos" {
  description = "Nombre del depósito de Cloud Storage de los respaldos cifrados y del estado de vigilancia."
  type        = string
  default     = "gobernanza-contable-respaldos"
}

variable "clave_web_con_referentes" {
  description = "Restringe la clave de API del cliente web a los referentes del sitio (web.app, firebaseapp.com y localhost:5173). Encendida el 2026-12-23 (fase 3, paso 11); vale true por defecto para que un apply sin la opción no la vuelva a abrir."
  type        = bool
  default     = true
}
