# Deploy to a cloud server

> [!WARNING]
> **A starting point, not a production setup.** Everything runs on one server, including the database and its dumps. If that server is lost, so is the data, unless copies exist elsewhere. There is no monitoring, no failover and no scheduled backup.
>
> Before using it with real data:
>
> - Use a new, empty server. The playbook overwrites the Caddy and Docker configuration.
> - Set `ALLOWED_LOGIN_EMAILS` to limit who can sign in. By default, anyone with an account at the OAuth provider can sign in, and their AI usage is billed to your API keys.
> - Copy the dumps, `.env` and the vault password to a safe place outside the server.
> - Try a restore once.

An example to copy and adapt: OpenTofu creates one server, Ansible installs and upgrades RAGNA Studio on it. To set up a server by hand instead, see [Self-hosting](https://docs.ragna.io/self-hosting).

| Folder            | Does                                                                             |
| ----------------- | -------------------------------------------------------------------------------- |
| `tofu/<provider>` | Creates the server and its firewall on Hetzner, AWS or Azure                     |
| `ansible`         | Installs Docker and Caddy, dumps the database, copies `.env`, runs the installer |

**Creates:** one Ubuntu 24.04 server with 4 vCPU and 8 GB RAM, a public IPv4 address and a firewall. The provider bills them until they are deleted.

**Needed:** [OpenTofu](https://opentofu.org/docs/intro/install/), [Ansible](https://docs.ansible.com/ansible/latest/installation_guide/), an account at the provider, a domain, an OAuth client and an AI key.

## 1. Create the server

To use an existing Ubuntu server, skip this step. The playbook stops if that server already has Docker or Caddy.

| Provider | Folder         | Credentials                                                | SSH user    |
| -------- | -------------- | ---------------------------------------------------------- | ----------- |
| Hetzner  | `tofu/hetzner` | `export HCLOUD_TOKEN=...`                                  | `root`      |
| AWS      | `tofu/aws`     | The AWS CLI, for example `aws sso login` and `AWS_PROFILE` | `ubuntu`    |
| Azure    | `tofu/azure`   | `az login`, then `az account set --subscription ...`       | `azureuser` |

```bash
cd deploy/tofu/hetzner                         # or aws, azure
cp -n terraform.tfvars.example terraform.tfvars
```

Edit `terraform.tfvars`: the public SSH key and the addresses that may use SSH. Never allow `0.0.0.0/0`. Then:

```bash
tofu init
tofu apply
```

The output is the server's IP address.

**Keep the state file `terraform.tfstate`.** OpenTofu needs it for later changes. It contains no RAGNA Studio secrets. A team needs a shared [state backend](https://opentofu.org/docs/language/settings/backends/configuration/) with locking instead of a local file.

## 2. Create the DNS records

Point two A records at the IP address, for example `app.example.com` and `api.example.com`. Do this before step 4: Caddy needs them to get its TLS certificates.

## 3. Write the settings

```bash
cd ../../ansible
cp -n inventory.example.yml inventory.yml      # then set IP address, SSH user and the two domains
VERSION=X.Y.Z                                  # from the GitHub releases, without the v
[ -e .env ] || {
  curl -fsSL "https://raw.githubusercontent.com/ragna-ai/ragna-studio/v$VERSION/.env.example" -o .env &&
    echo "RAGNA_VERSION=\"$VERSION\"" >> .env
}
```

The downloaded `.env` has values for development. Set these, with your own domains instead of `example.com`:

```bash
NODE_ENV="production"
LOG_LEVEL="info"
APP_URL="https://app.example.com"
TRUSTED_ORIGINS="https://app.example.com"
API_BASE_URL="https://api.example.com"
NUXT_PUBLIC_API_BASE_URL="https://api.example.com"
COOKIE_DOMAIN=".example.com"
```

And fill in these:

| Setting                                               | Value                                                                                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `BETTER_AUTH_SECRET`, `DB_PASSWORD`, `REDIS_PASSWORD` | A new `openssl rand -hex 32` for each                                                                                                                        |
| `APP_KEY`                                             | `base64:` followed by the output of `openssl rand -base64 32`                                                                                                |
| OAuth client and `ALLOWED_LOGIN_EMAILS`               | See [Sign-in and access](https://docs.ragna.io/self-hosting/sign-in-and-access)                                                                              |
| AI key                                                | At least one, for example `ANTHROPIC_API_KEY`                                                                                                                |
| `EMBEDDING_PROFILE`                                   | For knowledge search. The default `openai` needs `OPENAI_API_KEY`, see [Knowledge search](https://docs.ragna.io/self-hosting/configuration#knowledge-search) |
| `MAIL_*` and `SMTP_*`                                 | Optional, see [Optional providers](https://docs.ragna.io/self-hosting/optional-providers)                                                                    |
| `S3_*`, `MEDIA_URL` and `NUXT_PUBLIC_MEDIA_URL`       | Optional, see [Storage](https://docs.ragna.io/self-hosting/storage)                                                                                          |

The playbook stops if `BETTER_AUTH_SECRET`, `DB_PASSWORD` or `REDIS_PASSWORD` still has its placeholder value.

Then encrypt the file:

```bash
ansible-vault encrypt .env
```

**Keep `.env` and the vault password in a secret store.** Without the secrets in `.env`, stored connections can't be decrypted, not even from a backup.

## 4. Install

Log in once over SSH to accept the host key. Then:

```bash
ansible-playbook -i inventory.yml --ask-vault-pass playbook.yml
```

Open the app domain and sign in.

## Change a setting or upgrade

Before an upgrade, read the [release notes](https://github.com/ragna-ai/ragna-studio/releases). Plan for a short interruption.

```bash
ansible-vault edit .env                        # for an upgrade, change RAGNA_VERSION
ansible-playbook -i inventory.yml --ask-vault-pass playbook.yml
```

Each run first dumps the database to `/opt/ragna-studio-dumps` and stops if that fails. If Postgres is down and the playbook has to fix it, add `-e skip_dump=true`.

**Don't change these after the first install:**

- `APP_KEY` and `BETTER_AUTH_SECRET`: stored connections can't be decrypted with a new value. To replace `APP_KEY`, keep the old one in `APP_PREVIOUS_KEYS`.
- `DB_PASSWORD`: Postgres keeps the old password, so RAGNA Studio can't connect.

### Undo a failed upgrade

Migrations only go forward, so changing `RAGNA_VERSION` back is not enough.

1. On the server, find the dump from before the upgrade in `/opt/ragna-studio-dumps`.
2. Follow [Restore a dump](https://docs.ragna.io/self-hosting/upgrades-and-backups#restore-a-dump) up to "Start RAGNA Studio again".
3. Set `RAGNA_VERSION` back to the old version with `ansible-vault edit .env` and run the playbook.

Everything that users changed after that dump is lost.

## Operate

- **Health:** `https://api.example.com/health` answers when the API runs. It doesn't check the database.
- **Logs:** run `sudo docker compose -p ragna_studio logs -f` on the server.
- **Monitor** the health URL and the free disk space. Dumps pile up until they are deleted.
- **Back up** the dumps, `.env` and the S3 buckets. The dumps don't contain the files in the buckets. This copies all dumps to the current folder:

  ```bash
  SERVER=root@203.0.113.20   # example: replace with your SSH user and the server's IP address
  ssh "$SERVER" sudo tar -C /opt -c ragna-studio-dumps | tar -x
  ```

- **Move to a new server:** run steps 1 to 4 in a new copy of this folder with the same `.env`, then restore the dump.
- **Reboot** now and then. Security updates install automatically, but a new kernel needs a reboot. RAGNA Studio starts again by itself.
- **Delete the server:** first remove `prevent_destroy` in `main.tf`, then run `tofu destroy`. The database is deleted with it. `prevent_destroy` doesn't protect against deleting the server in the provider's console.

## Troubleshooting

- **SSH times out:** the operator's IP address has changed. Update `ssh_allowed_cidrs` and run `tofu apply`.
- **The provider rejects the server size:** new accounts often have a low vCPU limit, and not every region has every size. Request a higher limit, or set another size or region in `terraform.tfvars`.
- **AWS finds no default VPC:** create one with `aws ec2 create-default-vpc --region <region>`, using the region from `terraform.tfvars` (default `eu-central-1`).
- **File uploads fail with Azure Blob Storage:** it has no S3 API. Use another provider's bucket.
- **No emails arrive:** the values in `.env.example` are for local development. Set up [mail](https://docs.ragna.io/self-hosting/optional-providers). Many clouds block outgoing mail on port 25. Use port 587 or Brevo.

## Limits

One server with Docker Compose. Kubernetes, managed databases and upgrades without downtime are not covered.
