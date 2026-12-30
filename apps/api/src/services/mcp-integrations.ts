import type { McpAccess, McpIntegrationId } from '@repo/database';
import type { AnyToolDefinition } from '@repo/ai';
import { datasetToolDefinitions, filterByAccess } from '@repo/ai';

/** New MCP resource types register here. */
export const mcpIntegrationDefinitions: Record<McpIntegrationId, AnyToolDefinition[]> = {
  datasets: datasetToolDefinitions,
};

/** `write` implies read. */
export function getAllowedToolDefinitions(access: McpAccess): AnyToolDefinition[] {
  const allowed: AnyToolDefinition[] = [];

  for (const integrationId of Object.keys(mcpIntegrationDefinitions) as McpIntegrationId[]) {
    const level = access[integrationId] ?? 'off';
    if (level === 'off') continue;
    allowed.push(...filterByAccess(mcpIntegrationDefinitions[integrationId], level));
  }

  return allowed;
}
