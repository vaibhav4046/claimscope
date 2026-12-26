variable "region" {
  description = "AWS region. London keeps UK claims data in the UK."
  type        = string
  default     = "eu-west-2"
}

variable "name" {
  description = "Prefix for every resource name."
  type        = string
  default     = "claimscope"
}

variable "image_tag" {
  description = "Tag of the image pushed to the ECR repository. Use the commit hash."
  type        = string
}

variable "certificate_arn" {
  description = "ACM certificate for HTTPS. Empty serves plain HTTP, which is only fit for a short demo."
  type        = string
  default     = ""
}

variable "desired_count" {
  description = "Tasks to run when idle."
  type        = number
  default     = 1
}

variable "max_count" {
  description = "Most tasks autoscaling may start."
  type        = number
  default     = 3
}
