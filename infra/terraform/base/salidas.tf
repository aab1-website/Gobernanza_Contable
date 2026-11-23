output "wif_provider" {
  description = "Valor para el secreto GCP_WIF_PROVIDER de GitHub (se carga en el bloque 5)."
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
