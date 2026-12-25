terraform {
  required_version = ">= 1.8.0"

  required_providers {
    hcloud = {
      source  = "hetznercloud/hcloud"
      version = "~> 1.72"
    }
  }
}

# Reads the API token from HCLOUD_TOKEN.
provider "hcloud" {}

variable "name" {
  description = "Name of the server and its firewall."
  type        = string
  default     = "ragna-studio"
}

variable "ssh_public_key" {
  description = "Public SSH key of the operator."
  type        = string
}

variable "ssh_allowed_cidrs" {
  description = "Addresses that may use SSH, for example [\"203.0.113.10/32\"]."
  type        = list(string)

  validation {
    condition     = length(var.ssh_allowed_cidrs) > 0
    error_message = "Set at least one address, or Ansible can't reach the server."
  }
}

variable "location" {
  description = "Hetzner location."
  type        = string
  default     = "nbg1"
}

variable "server_type" {
  description = "Hetzner server type. Not every type is available in every location."
  type        = string
  default     = "cx33" # 4 vCPU, 8 GB RAM
}

resource "hcloud_ssh_key" "operator" {
  name       = var.name
  public_key = var.ssh_public_key
}

resource "hcloud_firewall" "web" {
  name = var.name

  rule {
    description = "SSH"
    direction   = "in"
    protocol    = "tcp"
    port        = "22"
    source_ips  = var.ssh_allowed_cidrs
  }

  dynamic "rule" {
    for_each = { HTTP = "80", HTTPS = "443" }

    content {
      description = rule.key
      direction   = "in"
      protocol    = "tcp"
      port        = rule.value
      source_ips  = ["0.0.0.0/0", "::/0"]
    }
  }
}

resource "hcloud_server" "ragna_studio" {
  name         = var.name
  location     = var.location
  server_type  = var.server_type
  image        = "ubuntu-24.04"
  ssh_keys     = [hcloud_ssh_key.operator.id]
  firewall_ids = [hcloud_firewall.web.id]

  # The database is on this server. A new image or SSH key would replace it.
  lifecycle {
    prevent_destroy = true
    ignore_changes  = [image, ssh_keys]
  }
}

output "ipv4_address" {
  description = "For the two DNS records and the Ansible inventory."
  value       = hcloud_server.ragna_studio.ipv4_address
}
