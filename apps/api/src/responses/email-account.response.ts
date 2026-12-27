import type { EmailAccount } from '@repo/database';
import type { EmailAccountStatus, EmailAccountSummary } from '../services/email.service';

export interface EmailAccountSummaryDto {
  id: string;
  integrationId: EmailAccountSummary['integrationId'];
  email: string;
  defaultAgentId: string | null;
  syncState: EmailAccountSummary['syncState'];
  lastSyncedAt: Date | null;
}

export interface EmailAccountDto {
  id: string;
  userId: string;
  connectionId: string;
  integrationId: EmailAccount['integrationId'];
  email: string;
  syncCursor: string | null;
  defaultAgentId: string | null;
  syncState: EmailAccount['syncState'];
  lastSyncedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

/** Sent without an envelope key. */
export interface EmailAccountStatusResponse {
  connected: boolean;
  account: EmailAccountSummaryDto | null;
}

export interface EmailAccountSyncResponse {
  account: EmailAccountSummaryDto | null;
}

export interface EmailAccountResponse {
  account: EmailAccountDto;
}

function toEmailAccountSummaryDto(account: EmailAccountSummary): EmailAccountSummaryDto {
  return {
    id: account.id,
    integrationId: account.integrationId,
    email: account.email,
    defaultAgentId: account.defaultAgentId,
    syncState: account.syncState,
    lastSyncedAt: account.lastSyncedAt,
  };
}

function toEmailAccountDto(account: EmailAccount): EmailAccountDto {
  return {
    id: account.id,
    userId: account.userId,
    connectionId: account.connectionId,
    integrationId: account.integrationId,
    email: account.email,
    syncCursor: account.syncCursor,
    defaultAgentId: account.defaultAgentId,
    syncState: account.syncState,
    lastSyncedAt: account.lastSyncedAt,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    deletedAt: account.deletedAt,
  };
}

export function toEmailAccountStatusResponse({
  connected,
  account,
}: EmailAccountStatus): EmailAccountStatusResponse {
  return { connected, account: account ? toEmailAccountSummaryDto(account) : null };
}

export function toEmailAccountSyncResponse(
  account: EmailAccountSummary | null,
): EmailAccountSyncResponse {
  return { account: account ? toEmailAccountSummaryDto(account) : null };
}

export function toEmailAccountResponse(account: EmailAccount): EmailAccountResponse {
  return { account: toEmailAccountDto(account) };
}
