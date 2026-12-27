import type { CatalogEntry, IntegrationConnectionDto, IntegrationId } from '@repo/integrations';

export interface CatalogEntryDto {
  id: IntegrationId;
  provider: CatalogEntry['provider'];
  category: CatalogEntry['category'];
  authType: CatalogEntry['authType'];
}

export interface ConnectionDto {
  id: string;
  provider: IntegrationConnectionDto['provider'];
  externalEmail: IntegrationConnectionDto['externalEmail'];
  displayName: IntegrationConnectionDto['displayName'];
  scopes: string[];
  integrations: IntegrationId[];
  status: IntegrationConnectionDto['status'];
  createdAt: string;
}

export interface IntegrationCatalogResponse {
  integrations: CatalogEntryDto[];
}

export interface IntegrationConnectionListResponse {
  connections: ConnectionDto[];
}

export interface IntegrationConnectResponse {
  url: string;
}

function toCatalogEntryDto(entry: CatalogEntry): CatalogEntryDto {
  return {
    id: entry.id,
    provider: entry.provider,
    category: entry.category,
    authType: entry.authType,
  };
}

function toConnectionDto(connection: IntegrationConnectionDto): ConnectionDto {
  return {
    id: connection.id,
    provider: connection.provider,
    externalEmail: connection.externalEmail,
    displayName: connection.displayName,
    scopes: connection.scopes,
    integrations: connection.integrations,
    status: connection.status,
    createdAt: connection.createdAt,
  };
}

export function toIntegrationCatalogResponse(entries: CatalogEntry[]): IntegrationCatalogResponse {
  return { integrations: entries.map(toCatalogEntryDto) };
}

export function toIntegrationConnectionListResponse(
  connections: IntegrationConnectionDto[],
): IntegrationConnectionListResponse {
  return { connections: connections.map(toConnectionDto) };
}

export function toIntegrationConnectResponse(url: string): IntegrationConnectResponse {
  return { url };
}
