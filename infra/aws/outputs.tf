output "url" {
  description = "Where the app answers."
  value       = "${var.certificate_arn == "" ? "http" : "https"}://${aws_lb.web.dns_name}"
}

output "repository_url" {
  description = "Push the image here before the first apply of the service."
  value       = aws_ecr_repository.web.repository_url
}
