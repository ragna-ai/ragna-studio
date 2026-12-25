terraform {
  required_version = ">= 1.8.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.16"
    }
  }
}

# Reads the credentials and the subscription from the Azure CLI or the ARM_* variables.
provider "azurerm" {
  resource_providers_to_register = ["Microsoft.Compute", "Microsoft.Network"]

  features {}
}

variable "name" {
  description = "Name of the resource group and everything in it."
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

variable "location" {
  description = "Azure region."
  type        = string
  default     = "germanywestcentral"
}

variable "vm_size" {
  description = "Azure VM size (x86). Not every size is available in every region."
  type        = string
  default     = "Standard_B4als_v2" # 4 vCPU, 8 GB RAM, burstable
}

resource "azurerm_resource_group" "ragna_studio" {
  name     = var.name
  location = var.location
}

resource "azurerm_virtual_network" "ragna_studio" {
  name                = var.name
  resource_group_name = azurerm_resource_group.ragna_studio.name
  location            = azurerm_resource_group.ragna_studio.location
  address_space       = ["10.0.0.0/16"]
}

resource "azurerm_subnet" "ragna_studio" {
  name                 = var.name
  resource_group_name  = azurerm_resource_group.ragna_studio.name
  virtual_network_name = azurerm_virtual_network.ragna_studio.name
  address_prefixes     = ["10.0.0.0/24"]
}

resource "azurerm_public_ip" "ragna_studio" {
  name                = var.name
  resource_group_name = azurerm_resource_group.ragna_studio.name
  location            = azurerm_resource_group.ragna_studio.location
  allocation_method   = "Static"
}

resource "azurerm_network_security_group" "web" {
  name                = var.name
  resource_group_name = azurerm_resource_group.ragna_studio.name
  location            = azurerm_resource_group.ragna_studio.location

  security_rule {
    name                       = "SSH"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_address_prefixes    = var.ssh_allowed_cidrs
    source_port_range          = "*"
    destination_address_prefix = "*"
    destination_port_range     = "22"
  }

  security_rule {
    name                       = "Web"
    priority                   = 110
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_address_prefix      = "*"
    source_port_range          = "*"
    destination_address_prefix = "*"
    destination_port_ranges    = ["80", "443"]
  }
}

resource "azurerm_network_interface" "ragna_studio" {
  name                = var.name
  resource_group_name = azurerm_resource_group.ragna_studio.name
  location            = azurerm_resource_group.ragna_studio.location

  ip_configuration {
    name                          = "public"
    subnet_id                     = azurerm_subnet.ragna_studio.id
    private_ip_address_allocation = "Dynamic"
    public_ip_address_id          = azurerm_public_ip.ragna_studio.id
  }
}

resource "azurerm_network_interface_security_group_association" "web" {
  network_interface_id      = azurerm_network_interface.ragna_studio.id
  network_security_group_id = azurerm_network_security_group.web.id
}

resource "azurerm_linux_virtual_machine" "ragna_studio" {
  name                            = var.name
  resource_group_name             = azurerm_resource_group.ragna_studio.name
  location                        = azurerm_resource_group.ragna_studio.location
  size                            = var.vm_size
  admin_username                  = "azureuser"
  disable_password_authentication = true
  network_interface_ids           = [azurerm_network_interface.ragna_studio.id]

  admin_ssh_key {
    username   = "azureuser"
    public_key = var.ssh_public_key
  }

  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "Premium_LRS"
    disk_size_gb         = 128
  }

  source_image_reference {
    publisher = "Canonical"
    offer     = "ubuntu-24_04-lts"
    sku       = "server"
    version   = "latest"
  }

  # The database is on this server. A new image or SSH key would replace it.
  lifecycle {
    prevent_destroy = true
    ignore_changes  = [source_image_reference, admin_ssh_key]
  }
}

output "ipv4_address" {
  description = "For the two DNS records and the Ansible inventory."
  value       = azurerm_public_ip.ragna_studio.ip_address
}
