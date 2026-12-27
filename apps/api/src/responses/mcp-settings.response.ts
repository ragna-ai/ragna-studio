import type { McpAccess, McpConnection, McpConnectionSummary } from '@repo/database';
import type { McpSettingsView } from '../services/mcp-settings.service';

export interface McpConnectionSummaryDto {
  id: string;
  clientId: string;
  clientName: string | null;
  workspaceId: string;
  workspaceName: string;
  createdAt: Date;
  lastUsedAt: Date | null;
}

export interface McpConnectionDto {
  id: string;
  clientId: string;
  workspaceId: string;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface McpSettingsResponse {
  enabled: boolean;
  access: McpAccess;
  connectorUrl: string;
}

export interface McpConnectionListResponse {
  connections: McpConnectionSummaryDto[];
}

export interface McpConnectionResponse {
  connection: McpConnectionDto;
}

function toMcpConnectionSummaryDto(connection: McpConnectionSummary): McpConnectionSummaryDto {
  return {
    id: connection.id,
    clientId: connection.clientId,
    clientName: connection.clientName,
    workspaceId: connection.workspaceId,
    workspaceName: connection.workspaceName,
    createdAt: connection.createdAt,
    lastUsedAt: connection.lastUsedAt,
  };
}

function toMcpConnectionDto(connection: McpConnection): McpConnectionDto {
  return {
    id: connection.id,
    clientId: connection.clientId,
    workspaceId: connection.workspaceId,
    lastUsedAt: connection.lastUsedAt,
    createdAt: connection.createdAt,
  };
}

export function toMcpSettingsResponse(settings: McpSettingsView): McpSettingsResponse {
  return {
    enabled: settings.enabled,
    access: settings.access,
    connectorUrl: settings.connectorUrl,
  };
}

export function toMcpConnectionListResponse(
  connections: McpConnectionSummary[],
): McpConnectionListResponse {
  return { connections: connections.map(toMcpConnectionSummaryDto) };
}

export function toMcpConnectionResponse(connection: McpConnection): McpConnectionResponse {
  return { connection: toMcpConnectionDto(connection) };
}
