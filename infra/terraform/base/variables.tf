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
  description = "Único contexto del claim sub que puede autenticarse (rama main)."
  type        = string
  default     = "ref:refs/heads/main"
}

variable "rango_subred" {
  description = "Rango IPv4 de la subred privada de us-east1."
  type        = string
  default     = "10.10.0.0/24"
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
