terraform {
  required_version = ">= 1.8.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }
}

# Reads the credentials from the AWS CLI or the AWS_* variables.
provider "aws" {
  region = var.region
}

variable "name" {
  description = "Name of the server, its firewall and its SSH key."
  type        = string
  default     = "ragna-studio"
}

variable "ssh_public_key" {
  description = "Public SSH key of the operator."
  type        = string
}

variable "ssh_allowed_cidrs" {
  description = "IPv4 addresses that may use SSH, for example [\"203.0.113.10/32\"]."
  type        = list(string)

  validation {
    condition     = length(var.ssh_allowed_cidrs) > 0
    error_message = "Set at least one address, or Ansible can't reach the server."
  }
}

variable "region" {
  description = "AWS region. It needs a default VPC."
  type        = string
  default     = "eu-central-1"
}

variable "instance_type" {
  description = "EC2 instance type (x86)."
  type        = string
  default     = "c6a.xlarge" # 4 vCPU, 8 GB RAM
}

data "aws_ssm_parameter" "ubuntu" {
  name = "/aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id"
}

resource "aws_key_pair" "operator" {
  key_name   = var.name
  public_key = var.ssh_public_key
}

resource "aws_security_group" "web" {
  name = var.name

  ingress {
    description = "SSH"
    protocol    = "tcp"
    from_port   = 22
    to_port     = 22
    cidr_blocks = var.ssh_allowed_cidrs
  }

  dynamic "ingress" {
    for_each = { HTTP = 80, HTTPS = 443 }

    content {
      description = ingress.key
      protocol    = "tcp"
      from_port   = ingress.value
      to_port     = ingress.value
      cidr_blocks = ["0.0.0.0/0"]
    }
  }

  # Without this rule, the server can't connect to anything.
  egress {
    protocol    = "-1"
    from_port   = 0
    to_port     = 0
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_instance" "ragna_studio" {
  ami                    = data.aws_ssm_parameter.ubuntu.insecure_value
  instance_type          = var.instance_type
  key_name               = aws_key_pair.operator.key_name
  vpc_security_group_ids = [aws_security_group.web.id]
  tags                   = { Name = var.name }

  root_block_device {
    volume_type = "gp3"
    volume_size = 80
    encrypted   = true
  }

  metadata_options {
    http_tokens = "required"
  }

  # The database is on this server. A new image or SSH key would replace it.
  lifecycle {
    prevent_destroy = true
    ignore_changes  = [ami, key_name]
  }
}

# Keeps the address when the server is stopped and started.
resource "aws_eip" "ragna_studio" {
  instance = aws_instance.ragna_studio.id
  tags     = { Name = var.name }
}

output "ipv4_address" {
  description = "For the two DNS records and the Ansible inventory."
  value       = aws_eip.ragna_studio.public_ip
}
