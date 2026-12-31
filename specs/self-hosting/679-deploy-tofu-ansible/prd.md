---
type: prd
status: implemented
status_date: 2026-12-25
spec_format: v2
---

# Deploy with OpenTofu and Ansible: an example for one cloud server (PRD)

> PR #680. Issue #679. Extends [self-hosting](../prd.md). The manual tests on a real server are still
> unticked in the PR.

An operator who wants RAGNA Studio on a cloud server creates the server by hand and answers the
installer's questions over SSH. This PRD adds a small example in `deploy/`: OpenTofu creates the
server, Ansible sets it up and upgrades it.

It is an example to copy and adapt, not a supported platform. Less is more: every part that the
installer or a README sentence can cover stays out.

## Problem

- The docs describe manual setup only. A second server or a rebuild means the same work again.
- The installer asks its questions in a terminal, so a full setup can't run unattended.
- Migrations only go forward, and the docs show no dump or restore commands. A failed upgrade has no
  documented way back.
- The maintainer wants the same deployment on Hetzner, AWS and Azure.

## Goals

- A new instance comes from two commands plus two DNS records.
- An upgrade or a changed setting is one edited value and one command.
- **Success signal:** the maintainer creates, upgrades and rebuilds an instance on Hetzner by
  following only `deploy/README.md`.

## Non-goals

- **Kubernetes, managed databases, high availability.** One server with the existing Compose files.
- **DNS records and storage buckets.** The operator brings both. Azure Blob Storage has no S3 API, so
  an Azure instance uses another provider's buckets.
- **Scheduled and off-server backups.** The example dumps the database before each run. Copying dumps
  elsewhere stays the operator's job.
- **A separate data disk.** See Decisions.
- **Extra OS hardening.** Security updates and a closed firewall are included, more is not.

## Phases

One phase: the playbook with Hetzner, AWS and Azure (US-1 to US-4), all in one PR.

## User stories

Role: operator.

### US-1 Create the server (P1)

As an operator, I want to create a ready server from a few values, so that I can repeat the setup.

- **US-1.1** Given a provider account, an SSH key and the allowed SSH addresses, when the operator
  applies the configuration, then a server exists and its IP address is shown.
- **US-1.2** Given the created server, when a client connects from any address, then only the web
  ports answer, and SSH answers only from the allowed addresses.
- **US-1.3** Given no allowed SSH addresses, when the operator applies the configuration, then it asks
  for them and has no open default.
- **US-1.4** Given a running server, when a change to the configuration would replace it, then
  OpenTofu refuses.

### US-2 Install, change and upgrade (P1)

As an operator, I want one command that brings the server to the state in my `.env`, so that nothing
has to be answered or edited on the server.

- **US-2.1** Given a new server, both DNS records and a complete `.env`, when the operator runs the
  playbook, then the app domain loads over HTTPS.
- **US-2.2** Given a running instance, when the operator changes the version or a setting in `.env` and
  runs the playbook, then the change is active and all data is still there.
- **US-2.3** Given an `.env` without a sign-in provider or AI key, when the operator runs the playbook,
  then it fails and names the missing setting.
- **US-2.4** Given an existing Ubuntu server that OpenTofu did not create, when the operator runs the
  playbook against it, then the result is the same.
- **US-2.5** Given a server that already has Docker or Caddy from another setup, when the operator runs
  the playbook, then it stops before it changes the server, unless the operator allows it.
- **US-2.6** Given an `.env` that still has a placeholder secret from `.env.example`, when the operator
  runs the playbook, then it stops before it changes the server.

### US-3 Dump and restore (P1)

As an operator, I want a database dump before every change, so that a failed upgrade or a lost server
is not the end of the data.

- **US-3.1** Given a running instance, when the operator runs the playbook, then a new dump exists
  before anything else changes.
- **US-3.2** Given a dump that fails, when the playbook runs, then it stops and the instance keeps
  running unchanged.
- **US-3.3** Given a dump and the same `.env`, when the operator follows the restore steps on a new
  server, then users find their workspaces, chats and connections as before.

### US-4 AWS and Azure (P2)

As an operator, I want the same deployment on AWS and Azure, so that I can use the provider my
organization already has.

- **US-4.1** Given an AWS or Azure account, when the operator follows US-1 to US-3 there, then the same
  criteria hold.
- **US-4.2** Rule: the playbook contains no provider-specific steps.

## Testing

CI has no cloud account. It runs `tofu fmt -check`, `tofu validate` and `ansible-lint`. Everything
else is checked by hand on a throwaway server, and the result goes into the PR.

| Criterion                | Level                         | Folder       |
| ------------------------ | ----------------------------- | ------------ |
| US-1.1 to US-1.4         | manual, real provider account | PR test plan |
| US-2.1 to US-2.6         | manual, real server           | PR test plan |
| US-3.1 to US-3.3, US-4.1 | manual, real server           | PR test plan |
| US-4.2                   | review                        | `deploy/`    |

## Standards checklist

- **Deletion, retention, erasure:** n/a, no application data changes.
- **Docs:** `self-hosting/upgrades-and-backups.mdx` gets the dump and restore commands. The cloud
  server page (PR #678) links to `deploy/`.

## Decisions

- **Ansible sets up the server, not cloud-init.** cloud-init runs once, and on Hetzner a change to its
  data replaces the server. Settings and versions change often. The cloud-init sample stays in the docs
  as the simple route by hand.
- **No separate data disk.** It would let a server be replaced without a restore, but adds formatting,
  mount order and device names per provider. It also doesn't help against a bad upgrade or deleted
  data. A dump covers all three. The cost: a server that dies loses everything since the last dump that
  was copied elsewhere.

## Design

```text
deploy/
  README.md
  tofu/<provider>/main.tf     # hetzner, aws, azure: firewall, SSH key, server, variables, outputs
  ansible/playbook.yml        # one play, no roles
```

Plus the provider lock file, and example files for the variables and inventory. Git ignores state,
`terraform.tfvars`, the inventory and `.env`.

**OpenTofu.** `ssh_allowed_cidrs` and `ssh_public_key` have no default. The server has
`prevent_destroy` and ignores changes to image and SSH keys, because both would replace it. No app
secrets reach the state. OpenTofu never starts Ansible.

**Settings.** The operator keeps one `.env` next to the playbook, made from the release's
`.env.example` and encrypted with `ansible-vault`. It holds `RAGNA_VERSION`, `NODE_ENV="production"`
and the generated secrets. The inventory holds the address, login user and the two domains.

**Playbook order:**

1. Stop without a version or with placeholder secrets. Wait for SSH and for the first boot to finish.
   Stop if the server has Docker or Caddy but no dump folder from an earlier run.
2. Turn on automatic security updates.
3. Install Docker and Caddy from their official sources. Docker uses its `local` log driver, which
   limits log size. The Compose files set no limit.
4. If Postgres runs, write a dump with a timestamp. Stop when it fails.
5. Copy `.env`.
6. Run `scripts/install.sh` from the tag of `RAGNA_VERSION`. With an existing `.env` it asks nothing,
   checks required values, installs that version and waits until the services are healthy.

The installer needs no change for this.

**README, one or two sentences each:**

- Order: `tofu apply`, DNS, playbook. Caddy needs DNS for its certificates.
- `ALLOWED_LOGIN_EMAILS` decides who may sign in. An empty list lets every Google or Microsoft
  account sign in. That is the default and the operator's choice.
- Never go back to an older version. Restore the dump instead.
- Keep `.env` and the vault password safe. Without them, stored connections can't be decrypted.
- Copy dumps off the server and delete old ones.
- Redis needs no backup. The worker recreates workflow schedules from Postgres. Waiting jobs are lost.
- A new home IP blocks SSH: update the allowed address and apply again.
- Many clouds block outgoing port 25. Use port 587 or Brevo.

**To add a provider:** one folder in `deploy/tofu/` and one entry in the CI matrix.
