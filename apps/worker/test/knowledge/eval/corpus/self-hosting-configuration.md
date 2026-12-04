# Configuration

All settings live in `.env`. The [environment variables](/reference/environment-variables) reference lists every one.

## Domains

Use two hosts. The single-domain layout is not supported.

| Host              | Service  | Container port |
| ----------------- | -------- | -------------- |
| `app.example.com` | frontend | 3000           |
| `api.example.com` | backend  | 3010           |

```bash title=".env"
APP_URL="https://app.example.com"
API_BASE_URL="https://api.example.com"
NUXT_PUBLIC_API_BASE_URL="https://api.example.com"
TRUSTED_ORIGINS="https://app.example.com"
COOKIE_DOMAIN=".example.com"
```

- `APP_URL` must be a full `http` or `https` URL. RAGNA Studio doesn't start with any other value.
- `NUXT_PUBLIC_API_BASE_URL` must be the public **https** API URL. The frontend derives the `wss://` WebSocket URL from it.
- `COOKIE_DOMAIN` is the parent domain. It is needed because app and api are separate hosts.
- `TRUSTED_ORIGINS` is a comma-separated list of allowed origins.
- Passkeys are bound to the host of `APP_URL`. Changing that host later makes every existing passkey stop working. Users then sign in with their provider and add new passkeys.

## Secrets

The installer generates these on the first run:

- `BETTER_AUTH_SECRET`
- `DB_PASSWORD`
- `REDIS_PASSWORD`

To set one by hand, use `openssl rand -hex 32`. Use hex: `DB_PASSWORD` becomes part of the database URL, so characters like `/` break the connection. Provider credentials come from the providers. That means API keys, OAuth client secrets and S3 keys. Don't generate those.

**Never rotate BETTER_AUTH_SECRET.**
Never change `BETTER_AUTH_SECRET` after the first start. Stored OAuth tokens become unreadable.
That affects connected Gmail, Outlook and LinkedIn accounts. Every session also ends.

## OAuth

Sign-in uses OAuth. Configure at least one provider: Google (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) or Microsoft (`MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID`).

Create an OAuth client at the provider to get the client ID and secret. Google calls it an OAuth client (Google Auth Platform, Clients). Microsoft calls it an app registration (Microsoft Entra ID).

The redirect URI per provider is:

```text
https://api.example.com/auth/callback/<provider>
```

Use `google` or `microsoft` as `<provider>`. LinkedIn is not a sign-in option. It is used only to publish posts and needs the connections redirect URI instead, see [Connections](/self-hosting/optional-providers#connections).

### Microsoft (Entra ID)

Two extra settings in the app registration:

- **Optional claim `xms_edov`:** under Token configuration, add it to the ID token. Entra sends no standard `email_verified` claim. Without `xms_edov`, RAGNA Studio can't confirm the email address. A user who signed up with another provider then can't sign in with Microsoft.
- **API permissions:** for Outlook mailboxes, add the delegated Microsoft Graph permissions `Mail.ReadWrite` and `Mail.Send`. Mailboxes connect through [connections](/integrations/connections), see [Connections](/self-hosting/optional-providers#connections).

## Restricting sign-up

By default every user who can reach RAGNA Studio and has an account at the OAuth provider can sign in. Restrict it with a comma-separated list:

```bash title=".env"
ALLOWED_LOGIN_EMAILS="you@example.com,teammate@example.com"
```

An empty value allows every user.

The list applies to every sign-in, including [passkeys](/getting-started/sign-in#passkeys). Removing an email blocks that user on their next sign-in.

## Language base URL

Set `NUXT_PUBLIC_I18N_BASE_URL` to the app URL, for example `https://app.example.com`. It replaces the default `https://ragna.io` used for language links.
