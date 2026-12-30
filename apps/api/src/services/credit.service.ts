import { config } from '@repo/config';
import type {
  AiModelPricing,
  CreditSpendState,
  CreditUsageEvent,
  CreditUsageFeature,
} from '@repo/database';
import {
  countCreditUsageEvents,
  getCreditSpendStateForOrganization,
  getMembershipByUserId,
  listCreditUsageEvents,
  resolveCreditSpendState,
} from '@repo/database';
import { logger } from '@repo/logger';
import { tryCatch } from '@repo/utils';
import {
  InternalServerErrorException,
  OrganizationDeletedException,
  OutOfCreditsException,
} from '../exceptions';

// 1 credit = 1,000,000 micro-credits.
const MICRO_CREDITS_PER_CREDIT = 1_000_000;

export interface CreditBalance {
  balanceCredits: number;
  balanceMicroCredits: string;
}

/** Omits cost, markup and unit prices (platform margin): map explicitly so they never leak. */
export interface CreditUsageEntry {
  id: string;
  feature: CreditUsageFeature;
  provider: string;
  modelDisplayName: string;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number | null;
  credits: number;
  createdAt: Date;
}

export interface CreditUsagePage {
  usages: CreditUsageEntry[];
  totalCount: number;
}

/** Null when CREDITS_ENABLED is off. An unpriced model is refused up front; without `pricing` only the balance is checked. */
export async function assertCanSpend({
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
    throw new InternalServerErrorException('Model is not chargeable: no token pricing configured');
  }

  const { error, data: spendState } = await tryCatch(() =>
    resolveCreditSpendState({ workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to resolve credit spend state', error);
    throw new InternalServerErrorException('Failed to resolve credit balance');
  }

  if (!spendState || !spendState.allowed) {
    throw new OutOfCreditsException('Out of credits');
  }

  return spendState;
}

/** Never creates an account. */
async function resolveOwnCreditSpendState({
  userId,
}: {
  userId: string;
}): Promise<CreditSpendState | null> {
  const { error: membershipError, data: membership } = await tryCatch(() =>
    getMembershipByUserId({ userId }),
  );

  if (membershipError !== null) {
    logger.error('Failed to resolve organization for credit balance', membershipError);
    throw new InternalServerErrorException('Failed to load credit balance');
  }

  if (!membership) {
    return null;
  }

  if (membership.organizationDeletedAt) {
    throw new OrganizationDeletedException();
  }

  const { error, data: spendState } = await tryCatch(() =>
    getCreditSpendStateForOrganization({ organizationId: membership.organizationId }),
  );

  if (error !== null) {
    logger.error('Failed to resolve credit spend state', error);
    throw new InternalServerErrorException('Failed to load credit balance');
  }

  return spendState;
}

/** No account reads as a zero balance. */
export async function getCreditBalanceForUser({
  userId,
}: {
  userId: string;
}): Promise<CreditBalance> {
  const spendState = await resolveOwnCreditSpendState({ userId });
  const balanceMicroCredits = spendState?.balanceMicroCredits ?? 0n;

  return {
    balanceCredits: Number(balanceMicroCredits) / MICRO_CREDITS_PER_CREDIT,
    // bigint isn't JSON-serialisable.
    balanceMicroCredits: balanceMicroCredits.toString(),
  };
}

function toCreditUsageEntry(event: CreditUsageEvent): CreditUsageEntry {
  return {
    id: event.id,
    feature: event.feature,
    provider: event.provider,
    modelDisplayName: event.modelDisplayName,
    inputTokens: event.inputTokens,
    outputTokens: event.outputTokens,
    reasoningTokens: event.reasoningTokens,
    credits: Number(event.chargedMicroCredits) / MICRO_CREDITS_PER_CREDIT,
    createdAt: event.createdAt,
  };
}

export async function listCreditUsageForUser({
  userId,
  page,
  limit,
  sort,
}: {
  userId: string;
  page: number;
  limit: number;
  sort: 'asc' | 'desc';
}): Promise<CreditUsagePage> {
  const spendState = await resolveOwnCreditSpendState({ userId });

  // No account means no usage.
  if (!spendState) {
    return { usages: [], totalCount: 0 };
  }

  const { creditAccountId } = spendState;
  const offset = (page - 1) * limit;

  const { error: countError, data: totalCount } = await tryCatch(() =>
    countCreditUsageEvents({ creditAccountId }),
  );

  if (countError !== null || totalCount === null) {
    logger.error('Failed to count credit usage events', countError);
    throw new InternalServerErrorException('Failed to load credit usage');
  }

  const { error, data: events } = await tryCatch(() =>
    listCreditUsageEvents({ creditAccountId, limit, offset, sort }),
  );

  if (error !== null || !events) {
    logger.error('Failed to list credit usage events', error);
    throw new InternalServerErrorException('Failed to load credit usage');
  }

  return {
    usages: events.map(toCreditUsageEntry),
    totalCount,
  };
}
