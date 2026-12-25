# Deploy to a cloud server

> [!WARNING]
> **A starting point, not a production setup.** Everything runs on one server, including the database and its dumps. If that server is lost, so is the data, unless copies exist elsewhere. There is no monitoring, no failover and no scheduled backup.
>
> Before using it with real data:
>
> - Use a new, empty server. The playbook overwrites the Caddy and Docker configuration.
> - Decide who may sign in. By default, every user with an account at the OAuth provider can, and uses the operator's AI keys. `ALLOWED_LOGIN_EMAILS` limits this.
> - Copy the dumps, `.env` and the vault password to a safe place outside the server.
> - Try a restore once.

An example to copy and adapt: OpenTofu creates one server, Ansible installs and upgrades RAGNA Studio on it. To set up a server by hand instead, see [Self-hosting](https://docs.ragna.io/self-hosting).

| Folder            | Does                                                                             |
| ----------------- | -------------------------------------------------------------------------------- |
| `tofu/<provider>` | Creates the server and its firewall on Hetzner, AWS or Azure                     |
| `ansible`         | Installs Docker and Caddy, dumps the database, copies `.env`, runs the installer |

The playbook also works on a new, empty Ubuntu server from another provider. Skip step 1 then. It stops if the server already has Docker or Caddy.

**Needed:** [OpenTofu](https://opentofu.org/docs/intro/install/), [Ansible](https://docs.ansible.com/ansible/latest/installation_guide/), an account at the provider, a domain, an OAuth client and an AI key.

## 1. Create the server

| Provider | Folder         | Sign in with                                               | Login user  |
| -------- | -------------- | ---------------------------------------------------------- | ----------- |
| Hetzner  | `tofu/hetzner` | `export HCLOUD_TOKEN=...`                                  | `root`      |
| AWS      | `tofu/aws`     | The AWS CLI, for example `aws sso login` and `AWS_PROFILE` | `ubuntu`    |
| Azure    | `tofu/azure`   | `az login`, then `az account set --subscription <name>`    | `azureuser` |

Sign in, then:

```bash
cd deploy/tofu/<provider>
cp terraform.tfvars.example terraform.tfvars   # SSH key and the addresses that may use SSH
tofu init
tofu apply
```

Allow SSH only from known addresses, never from `0.0.0.0/0`.

The output is the server's IP address. The state file `terraform.tfstate` stays on this machine. Keep it: OpenTofu needs it for later changes.

## 2. Create the DNS records

Point two A records at the IP address, for example `app.example.com` and `api.example.com`. Do this before step 4: Caddy needs them to get its TLS certificates.

## 3. Write the settings

```bash
cd ../../ansible
cp inventory.example.yml inventory.yml         # IP address, login user and the two domains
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

**`ALLOWED_LOGIN_EMAILS` decides who may sign in.** While it is empty, every user with an account at the OAuth provider can sign in and use the AI keys.

Then encrypt the file:

```bash
ansible-vault encrypt .env
```

**Keep `.env` and the vault password safe.** Without the secrets in it, stored connections can't be decrypted, not even from a backup.

## 4. Install

Log in once with `ssh <user>@<ip>` to accept the host key. Then:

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

**Don't change these after the first install:**

- `APP_KEY` and `BETTER_AUTH_SECRET`: stored connections can't be decrypted with a new value. To replace `APP_KEY`, keep the old one in `APP_PREVIOUS_KEYS`.
- `DB_PASSWORD`: Postgres keeps the old password, so RAGNA Studio can't connect.

**Don't go back to an older version by changing `RAGNA_VERSION` alone.** Migrations only go forward. Restore the dump from before the upgrade first.

## Backups

**The dumps are on the same server, and they don't contain the files in the S3 buckets.** Back up the buckets separately. Copy the dumps to another machine regularly, and delete old ones:

```bash
ssh <user>@<ip> sudo tar -C /opt -c ragna-studio-dumps | tar -x
```

To move to a new server or undo an upgrade, follow [Restore a dump](https://docs.ragna.io/self-hosting/upgrades-and-backups#restore-a-dump). In its last step, change `RAGNA_VERSION` here if needed and run the playbook instead of the installer.

## Good to know

- **SSH times out:** the operator's IP address has changed. Update `ssh_allowed_cidrs` and run `tofu apply`.
- **The provider rejects the server size:** new accounts often have a low vCPU limit, and not every region has every size. Request a higher limit, or set another size or region in `terraform.tfvars`.
- **AWS finds no default VPC:** create one with `aws ec2 create-default-vpc --region <region>`.
- **Azure Blob Storage doesn't work for files:** it has no S3 API. Use another provider's bucket.
- **No emails arrive:** many clouds block outgoing mail on port 25. Use port 587 or Brevo.
- **Kernel updates** install automatically but need a reboot now and then. RAGNA Studio starts again by itself.
- **Deleting the server:** OpenTofu refuses, because the database is on it. Remove `prevent_destroy` in `main.tf` first. This doesn't protect against deleting it in the provider's console.
