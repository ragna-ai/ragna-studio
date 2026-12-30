import { normalizeUsage } from '@repo/ai-core';
import { config } from '@repo/config';
import type { AiModelPricing, CreditSpendState, CreditUsageFeature } from '@repo/database';
import { resolveCreditSpendState, settleCreditUsage } from '@repo/database';
import { logger } from '@repo/logger';
import type { GenerateTextSteps } from './agent-trace';

export class InsufficientCreditsError extends Error {
  constructor(workspaceId: string) {
    super(
      `Insufficient credits: workspace ${workspaceId}'s billing account has no positive balance`,
    );
    this.name = 'InsufficientCreditsError';
  }
}

/** A platform configuration problem: buying credits does not fix it. */
export class ModelNotChargeableError extends Error {
  constructor(workspaceId: string) {
    super(
      `Model is not chargeable: workspace ${workspaceId}'s run targets a model with no token pricing configured`,
    );
    this.name = 'ModelNotChargeableError';
  }
}

/** Gating and settling are skipped together. An unpriced model is refused before the call. */
export async function gateCreditSpend({
  workspaceId,
  pricing,
}: {
  workspaceId: string;
  pricing?: AiModelPricing | null;
}): Promise<CreditSpendState | null> {
  if (!config.creditsEnabled) {
    return null;
  }

  if (pricing !== undefined && pricing?.kind !== 'token') {
    logger.error(
      `Refusing to start run for workspace ${workspaceId}: model has no chargeable token pricing`,
    );
    throw new ModelNotChargeableError(workspaceId);
  }

  const spendState = await resolveCreditSpendState({ workspaceId });
  if (!spendState?.allowed) {
    throw new InsufficientCreditsError(workspaceId);
  }

  return spendState;
}

/** `idempotencyKey` is stable across a retry of the same run, so it never charges twice. */
export interface UsageCharge {
  feature: CreditUsageFeature;
  refType: string;
  refId: string;
  idempotencyKey: string;
}

export interface SettleUsageChargeInput {
  spendState: CreditSpendState | null;
  workspaceId: string;
  userId: string;
  aiModelId: string;
  provider: string;
  steps: GenerateTextSteps;
  charge: UsageCharge;
  durationMs: number;
}

/** Null spendState is a no-op. A settlement failure must not discard a completed run. */
export async function settleUsageCharge({
  spendState,
  workspaceId,
  userId,
  aiModelId,
  provider,
  steps,
  charge,
  durationMs,
}: SettleUsageChargeInput): Promise<void> {
  if (!spendState) {
    return;
  }

  try {
    const normUsage = normalizeUsage(provider, steps);

    await settleCreditUsage({
      creditAccountId: spendState.creditAccountId,
      workspaceId,
      userId,
      aiModelId,
      feature: charge.feature,
      refType: charge.refType,
      refId: charge.refId,
      durationMs,
      idempotencyKey: charge.idempotencyKey,
      billableInputTokens: normUsage.billableInputTokens,
      billableOutputTokens: normUsage.billableOutputTokens,
      inputTokens: normUsage.inputTokens,
      outputTokens: normUsage.outputTokens,
      reasoningTokens: normUsage.reasoningTokens,
      // noCacheInputTokens is deliberately left out: display-only.
      cacheReadTokens: normUsage.cacheReadTokens,
      cacheWriteTokens: normUsage.cacheWriteTokens,
    });
  } catch (error) {
    logger.error(`Failed to settle credit usage ${charge.idempotencyKey}:`, error);
  }
}
