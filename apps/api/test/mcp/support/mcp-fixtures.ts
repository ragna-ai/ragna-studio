import { auth } from '@repo/auth/server';
import { config } from '@repo/config';
import type { McpAccess, McpConnection } from '@repo/database';
import { db, upsertMcpConnection, upsertMcpSettings } from '@repo/database';
import { oauthClient } from '@repo/database/schema';

export const TEST_MCP_CLIENT_ID = 'https://claude.example/mcp-client-metadata.json';

interface JwtSigningApi {
  signJWT(options: { body: { payload: Record<string, unknown> } }): Promise<{ token: string }>;
}

/** Normally written by CIMD discovery, so seed it. */
export async function seedOAuthClient({
  clientId = TEST_MCP_CLIENT_ID,
  name = 'Claude Desktop',
}: {
  clientId?: string;
  name?: string;
} = {}): Promise<void> {
  await db.insert(oauthClient).values({ clientId, name, redirectUris: [] });
}

export async function seedMcpConnection({
  userId,
  workspaceId,
  clientId = TEST_MCP_CLIENT_ID,
  access,
}: {
  userId: string;
  workspaceId: string;
  clientId?: string;
  access: McpAccess;
}): Promise<McpConnection> {
  await upsertMcpSettings({ userId, enabled: true, access });
  return upsertMcpConnection({ userId, clientId, workspaceId });
}

/** Signs via `signJWT` to skip the CIMD flow. Cast because `auth` erases plugin methods. */
export async function mintMcpAccessToken({
  userId,
  clientId = TEST_MCP_CLIENT_ID,
  scope = 'mcp offline_access',
  audience = config.mcpResourceUrl,
  expiresInSeconds = 3600,
}: {
  userId: string;
  clientId?: string;
  scope?: string;
  audience?: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const { baseURL } = await auth.$context;
  const jwtApi = auth.api as unknown as JwtSigningApi;
  const nowSeconds = Math.floor(Date.now() / 1000);

  const { token } = await jwtApi.signJWT({
    body: {
      payload: {
        sub: userId,
        aud: audience,
        iss: baseURL,
        client_id: clientId,
        azp: clientId,
        scope,
        iat: nowSeconds,
        exp: nowSeconds + expiresInSeconds,
      },
    },
  });

  return token;
}
