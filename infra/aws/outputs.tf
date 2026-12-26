output "url" {
  description = "Where the app answers."
  value       = "${var.certificate_arn == "" ? "http" : "https"}://${aws_lb.web.dns_name}"
}

output "repository_url" {
  description = "Create this first (apply -target=aws_ecr_repository.web), push the image, then apply the rest."
  value       = aws_ecr_repository.web.repository_url
}
