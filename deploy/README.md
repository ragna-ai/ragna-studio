# Deploy to a cloud server

An example to copy and adapt: OpenTofu creates one server, Ansible installs and upgrades RAGNA Studio on it. To set up a server by hand instead, see [Self-hosting](https://docs.ragna.io/self-hosting).

| Folder         | Does                                                                             |
| -------------- | -------------------------------------------------------------------------------- |
| `tofu/hetzner` | Creates the server and its firewall                                              |
| `ansible`      | Installs Docker and Caddy, dumps the database, copies `.env`, runs the installer |

The playbook also works on a fresh Ubuntu server from another provider. Skip step 1 then.

**Needed:** [OpenTofu](https://opentofu.org/docs/intro/install/), [Ansible](https://docs.ansible.com/ansible/latest/installation_guide/), a Hetzner Cloud API token, a domain, an OAuth client and an AI key.

## 1. Create the server

```bash
cd deploy/tofu/hetzner
cp terraform.tfvars.example terraform.tfvars   # SSH key and the addresses that may use SSH
export HCLOUD_TOKEN=...
tofu init
tofu apply
```

The output is the server's IP address. The state file `terraform.tfstate` stays on this machine. Keep it: OpenTofu needs it for later changes.

## 2. Create the DNS records

Point two A records at the IP address, for example `app.example.com` and `api.example.com`. Do this before step 4: Caddy needs them to get its TLS certificates.

## 3. Write the settings

```bash
cd ../../ansible
cp inventory.example.yml inventory.yml         # IP address and the two domains
VERSION=X.Y.Z                                  # from the GitHub releases, without the v
curl -fsSL "https://raw.githubusercontent.com/ragna-ai/ragna-studio/v$VERSION/.env.example" -o .env
echo "RAGNA_VERSION=\"$VERSION\"" >> .env
```

Edit `.env`:

| Setting                                               | Value                                                                           |
| ----------------------------------------------------- | ------------------------------------------------------------------------------- |
| `NODE_ENV`                                            | `production`                                                                    |
| Domains                                               | See [Domains](https://docs.ragna.io/self-hosting/configuration#domains)         |
| `BETTER_AUTH_SECRET`, `DB_PASSWORD`, `REDIS_PASSWORD` | A new `openssl rand -hex 32` for each                                           |
| `APP_KEY`                                             | `base64:` followed by the output of `openssl rand -base64 32`                   |
| OAuth client and `ALLOWED_LOGIN_EMAILS`               | See [Sign-in and access](https://docs.ragna.io/self-hosting/sign-in-and-access) |
| AI key                                                | At least one, for example `ANTHROPIC_API_KEY`                                   |
| `S3_*` and `MEDIA_URL`                                | Optional, see [Storage](https://docs.ragna.io/self-hosting/storage)             |

**Set `ALLOWED_LOGIN_EMAILS`.** While it is empty, every user with an account at the OAuth provider can sign in.

Then encrypt the file:

```bash
ansible-vault encrypt .env
```

**Keep `.env` and the vault password safe.** Without the secrets in it, stored connections can't be decrypted, not even from a backup.

## 4. Install

Log in once with `ssh root@<ip>` to accept the host key. Then:

```bash
ansible-playbook -i inventory.yml --ask-vault-pass playbook.yml
```

Open the app domain and sign in.

## Change a setting or upgrade

```bash
ansible-vault edit .env                        # for an upgrade, change RAGNA_VERSION
ansible-playbook -i inventory.yml --ask-vault-pass playbook.yml
```

Each run first dumps the database to `/opt/ragna-studio-dumps` and stops if that fails. If Postgres is down and the playbook has to fix it, add `-e skip_dump=true`.

**Don't go back to an older version by changing `RAGNA_VERSION` alone.** Migrations only go forward. Restore the dump from before the upgrade first.

## Backups

**The dumps are on the same server.** Copy them to another machine regularly, and delete old ones:

```bash
scp "root@<ip>:/opt/ragna-studio-dumps/*.dump" .
```

To move to a new server or undo an upgrade, follow [Restore a dump](https://docs.ragna.io/self-hosting/upgrades-and-backups#restore-a-dump). In its last step, change `RAGNA_VERSION` here if needed and run the playbook instead of the installer.

## Good to know

- **SSH times out:** the operator's IP address has changed. Update `ssh_allowed_cidrs` and run `tofu apply`.
- **No emails arrive:** many clouds block outgoing mail on port 25. Use port 587 or Brevo.
- **Kernel updates** install automatically but need a reboot now and then. RAGNA Studio starts again by itself.
- **Deleting the server:** OpenTofu refuses, because the database is on it. Remove `prevent_destroy` in `main.tf` first.
