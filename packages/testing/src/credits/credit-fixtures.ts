import type { AiModelPricing, CreditSettlement, CreditUsageFeature } from '@repo/database';
import {
  createAiModel,
  getOrCreateCreditAccountByOrganizationId,
  getOrganizationIdByUserId,
  grantCredits,
  settleCreditUsage,
} from '@repo/database';
import { assertConnectedToTestDatabase } from '../db/db-guard';

export interface SeedTokenPricedAiModelParams {
  provider?: string;
  model?: string;
  displayName?: string;
  nanoUsdPerInputToken?: number;
  nanoUsdPerOutputToken?: number;
  nanoUsdPerCacheReadToken?: number;
  nanoUsdPerCacheWriteToken?: number;
  /** Omit to use config.creditMarkupBps. */
  markupBps?: number;
}

export interface SeedTokenPricedAiModelResult {
  aiModelId: string;
  pricing: Extract<AiModelPricing, { kind: 'token' }>;
}

/** A real row because settleCreditUsage reads `pricing` from the database. */
export async function seedTokenPricedAiModel(
  params: SeedTokenPricedAiModelParams = {},
): Promise<SeedTokenPricedAiModelResult> {
  await assertConnectedToTestDatabase();

  const pricing: Extract<AiModelPricing, { kind: 'token' }> = {
    kind: 'token',
    nanoUsdPerInputToken: params.nanoUsdPerInputToken ?? 3000,
    nanoUsdPerOutputToken: params.nanoUsdPerOutputToken ?? 15000,
    ...(params.nanoUsdPerCacheReadToken !== undefined && {
      nanoUsdPerCacheReadToken: params.nanoUsdPerCacheReadToken,
    }),
    ...(params.nanoUsdPerCacheWriteToken !== undefined && {
      nanoUsdPerCacheWriteToken: params.nanoUsdPerCacheWriteToken,
    }),
    ...(params.markupBps !== undefined && { markupBps: params.markupBps }),
  };

  const aiModel = await createAiModel({
    provider: params.provider ?? 'anthropic',
    model: params.model ?? `test-model-${crypto.randomUUID()}`,
    modality: 'text',
    family: 'llm',
    size: 'small',
    displayName: params.displayName ?? 'Test Model',
    description: 'Seeded by packages/testing for credit system tests.',
    pricing,
    capabilities: {},
    meta: {},
  });

  return { aiModelId: aiModel.id, pricing };
}

export interface SeedCreditAccountParams {
  userId: string;
  /** Funded through a real `grantCredits` ledger entry. Defaults to 0. */
  balanceMicroCredits?: bigint;
}

export interface SeedCreditAccountResult {
  creditAccountId: string;
}

/** A zero balance still creates the account, which is not the same as no account. */
export async function seedCreditAccount(
  params: SeedCreditAccountParams,
): Promise<SeedCreditAccountResult> {
  await assertConnectedToTestDatabase();

  const organizationId = await getOrganizationIdByUserId({ userId: params.userId });
  if (!organizationId) {
    throw new Error(`seedCreditAccount: user ${params.userId} has no organization`);
  }

  const account = await getOrCreateCreditAccountByOrganizationId({ organizationId });

  const amount = params.balanceMicroCredits ?? 0n;
  if (amount !== 0n) {
    await grantCredits({
      creditAccountId: account.id,
      amountMicroCredits: amount,
      kind: 'grant',
      description: 'Seeded by packages/testing for credit system tests.',
      idempotencyKey: `grant:test-${crypto.randomUUID()}`,
    });
  }

  return { creditAccountId: account.id };
}

export interface SettleTestUsageParams {
  creditAccountId: string;
  workspaceId: string;
  userId: string;
  aiModelId: string;
  billableInputTokens?: number;
  billableOutputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  feature?: CreditUsageFeature;
  idempotencyKey?: string;
}

/** Uses the real `settleCreditUsage`. */
export async function settleTestUsage(
  params: SettleTestUsageParams,
): Promise<CreditSettlement | null> {
  const billableInputTokens = params.billableInputTokens ?? 1000;
  const billableOutputTokens = params.billableOutputTokens ?? 500;

  return settleCreditUsage({
    creditAccountId: params.creditAccountId,
    workspaceId: params.workspaceId,
    userId: params.userId,
    aiModelId: params.aiModelId,
    feature: params.feature ?? 'chat',
    refType: null,
    refId: null,
    durationMs: null,
    idempotencyKey: params.idempotencyKey ?? `chat:test-${crypto.randomUUID()}`,
    billableInputTokens,
    billableOutputTokens,
    inputTokens: billableInputTokens,
    outputTokens: billableOutputTokens,
    reasoningTokens: 0,
    cacheReadTokens: params.cacheReadTokens ?? 0,
    cacheWriteTokens: params.cacheWriteTokens ?? 0,
  });
}
