import { config } from '@repo/config';
import { count, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { isUniqueViolationError } from '../errors';
import type {
  AiModelPricing,
  CreditAccount,
  CreditLedgerKind,
  CreditUsageEvent,
  CreditUsageFeature,
  CreditUsageSource,
} from '../schema';
import { creditAccount, creditLedger, creditUsageEvent, user, workspace } from '../schema';

export type {
  AiModelPricing,
  CreditAccount,
  CreditLedgerKind,
  CreditUsageEvent,
  CreditUsageFeature,
  CreditUsageSource,
} from '../schema';

export interface CreditSpendState {
  creditAccountId: string;
  balanceMicroCredits: bigint;
  allowed: boolean;
}

export interface CreditSettlement {
  chargedMicroCredits: bigint;
  costNanoUsd: bigint;
  balanceAfterMicroCredits: bigint;
}

// Mirrors NormalizedUsage, duplicated so this package doesn't depend on @repo/ai. Map fields explicitly: a spread would forward extra ones.
interface NormalizedUsageFields {
  billableInputTokens: number;
  billableOutputTokens: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface SettleCreditUsageParams extends NormalizedUsageFields {
  creditAccountId: string;
  workspaceId: string;
  userId: string | null;
  aiModelId: string;
  feature: CreditUsageFeature;
  refType: string | null;
  refId: string | null;
  durationMs: number | null;
  idempotencyKey: string;
  /** 'estimated' marks counts the provider didn't report. */
  usageSource?: CreditUsageSource;
}

export interface GrantCreditsParams {
  creditAccountId: string;
  amountMicroCredits: bigint;
  kind: CreditLedgerKind;
  description: string | null;
  idempotencyKey: string;
}

/** Credit accounts are shared by all of an owner's workspaces; `workspaceId` only finds the account. Null means no account, so no credits. */
export async function resolveCreditSpendState({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<CreditSpendState | null> {
  const [row] = await db
    .select({
      creditAccountId: creditAccount.id,
      balanceMicroCredits: creditAccount.balanceMicroCredits,
    })
    .from(workspace)
    .innerJoin(creditAccount, eq(creditAccount.organizationId, workspace.organizationId))
    .where(eq(workspace.id, workspaceId));

  if (!row) {
    return null;
  }

  return {
    creditAccountId: row.creditAccountId,
    balanceMicroCredits: row.balanceMicroCredits,
    allowed: row.balanceMicroCredits > 0n,
  };
}

/** Same state for routes without a workspace. */
export async function getCreditSpendStateForOrganization({
  organizationId,
}: {
  organizationId: string;
}): Promise<CreditSpendState | null> {
  const [row] = await db
    .select({
      creditAccountId: creditAccount.id,
      balanceMicroCredits: creditAccount.balanceMicroCredits,
    })
    .from(creditAccount)
    .where(eq(creditAccount.organizationId, organizationId));

  if (!row) {
    return null;
  }

  return {
    creditAccountId: row.creditAccountId,
    balanceMicroCredits: row.balanceMicroCredits,
    allowed: row.balanceMicroCredits > 0n,
  };
}

/** Idempotent on `idempotencyKey`; null means already settled. */
export async function settleCreditUsage(
  params: SettleCreditUsageParams,
): Promise<CreditSettlement | null> {
  try {
    return await db.transaction(async (tx) => {
      // Read in the transaction so the `unitPrices` snapshot matches the row the charge used.
      const aiModelRow = await tx.query.aiModel.findFirst({
        where: { id: params.aiModelId },
        columns: { provider: true, model: true, displayName: true, pricing: true },
      });

      if (!aiModelRow) {
        throw new Error(`settleCreditUsage: ai model ${params.aiModelId} not found`);
      }

      const { pricing } = aiModelRow;
      // Fails closed: the gate should have refused, so pricing changed mid-run.
      if (!pricing || pricing.kind !== 'token') {
        throw new Error(
          `settleCreditUsage: ai model ${params.aiModelId} has no chargeable "token" pricing`,
        );
      }

      const charge = computeCharge({
        pricing,
        billableInputTokens: params.billableInputTokens,
        billableOutputTokens: params.billableOutputTokens,
        cacheReadTokens: params.cacheReadTokens,
        cacheWriteTokens: params.cacheWriteTokens,
      });

      // The balance may go negative. The row lock keeps `balanceAfter` consistent across concurrent settlements.
      const [debited] = await tx
        .update(creditAccount)
        .set({
          balanceMicroCredits: sql<bigint>`${creditAccount.balanceMicroCredits} - ${charge.chargedMicroCredits}`,
        })
        .where(eq(creditAccount.id, params.creditAccountId))
        .returning({ balanceMicroCredits: creditAccount.balanceMicroCredits });

      if (!debited) {
        throw new Error(`settleCreditUsage: credit account ${params.creditAccountId} not found`);
      }

      const [usageEvent] = await tx
        .insert(creditUsageEvent)
        .values({
          creditAccountId: params.creditAccountId,
          workspaceId: params.workspaceId,
          userId: params.userId,
          aiModelId: params.aiModelId,
          provider: aiModelRow.provider,
          model: aiModelRow.model,
          modelDisplayName: aiModelRow.displayName,
          feature: params.feature,
          refType: params.refType,
          refId: params.refId,
          inputTokens: params.inputTokens,
          outputTokens: params.outputTokens,
          reasoningTokens: params.reasoningTokens,
          cacheReadTokens: params.cacheReadTokens,
          cacheWriteTokens: params.cacheWriteTokens,
          billableInputTokens: params.billableInputTokens,
          billableOutputTokens: params.billableOutputTokens,
          unitPrices: pricing,
          markupBps: charge.markupBps,
          costNanoUsd: charge.costNanoUsd,
          actualCostNanoUsd: charge.actualCostNanoUsd,
          chargedMicroCredits: charge.chargedMicroCredits,
          durationMs: params.durationMs,
          usageSource: params.usageSource ?? 'measured',
        })
        .returning({ id: creditUsageEvent.id });

      if (!usageEvent) {
        throw new Error('settleCreditUsage: failed to insert usage event');
      }

      // Not ON CONFLICT DO NOTHING: throwing rolls back the debit and usage event, so nothing is charged twice.
      await tx.insert(creditLedger).values({
        creditAccountId: params.creditAccountId,
        amountMicroCredits: -charge.chargedMicroCredits,
        kind: 'usage',
        usageEventId: usageEvent.id,
        idempotencyKey: params.idempotencyKey,
        balanceAfterMicroCredits: debited.balanceMicroCredits,
        description: null,
      });

      return {
        chargedMicroCredits: charge.chargedMicroCredits,
        costNanoUsd: charge.costNanoUsd,
        balanceAfterMicroCredits: debited.balanceMicroCredits,
      };
    });
  } catch (error) {
    if (isIdempotencyKeyConflict(error)) {
      return null;
    }
    throw error;
  }
}

/** The only account-creation path: the credit gate must never create one on read. */
export async function getOrCreateCreditAccountByOrganizationId({
  organizationId,
}: {
  organizationId: string;
}): Promise<CreditAccount> {
  const [account] = await db
    .insert(creditAccount)
    .values({ organizationId })
    .onConflictDoUpdate({
      target: creditAccount.organizationId,
      // No-op: onConflictDoUpdate requires a `set`.
      set: { updatedAt: new Date() },
    })
    .returning();

  if (!account) {
    throw new Error(`Failed to resolve credit account for organization ${organizationId}`);
  }

  return account;
}

export async function grantCredits({
  creditAccountId,
  amountMicroCredits,
  kind,
  description,
  idempotencyKey,
}: GrantCreditsParams): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [credited] = await tx
        .update(creditAccount)
        .set({
          balanceMicroCredits: sql<bigint>`${creditAccount.balanceMicroCredits} + ${amountMicroCredits}`,
        })
        .where(eq(creditAccount.id, creditAccountId))
        .returning({ balanceMicroCredits: creditAccount.balanceMicroCredits });

      if (!credited) {
        throw new Error(`grantCredits: credit account ${creditAccountId} not found`);
      }

      await tx.insert(creditLedger).values({
        creditAccountId,
        amountMicroCredits,
        kind,
        usageEventId: null,
        idempotencyKey,
        balanceAfterMicroCredits: credited.balanceMicroCredits,
        description,
      });
    });
  } catch (error) {
    // A retried grant with the same idempotencyKey is a no-op.
    if (isIdempotencyKeyConflict(error)) {
      return;
    }
    throw error;
  }
}

/** Model names are denormalised on the row, so no join. */
export async function listCreditUsageEvents({
  creditAccountId,
  limit,
  offset,
  sort,
}: {
  creditAccountId: string;
  limit: number;
  offset: number;
  sort: 'asc' | 'desc';
}): Promise<CreditUsageEvent[]> {
  return db.query.creditUsageEvent.findMany({
    where: { creditAccountId },
    limit,
    offset,
    orderBy: (t, { asc, desc }) => (sort === 'asc' ? asc(t.createdAt) : desc(t.createdAt)),
  });
}

export async function countCreditUsageEvents({
  creditAccountId,
}: {
  creditAccountId: string;
}): Promise<number> {
  return db.$count(creditUsageEvent, eq(creditUsageEvent.creditAccountId, creditAccountId));
}

export interface CreditUsageByUser {
  /** Null once the author's account is hard-deleted. */
  userId: string | null;
  userName: string | null;
  eventCount: number;
  chargedMicroCredits: bigint;
}

export async function listCreditUsageByUser({
  organizationId,
}: {
  organizationId: string;
}): Promise<CreditUsageByUser[]> {
  const chargedMicroCredits =
    sql<bigint>`sum(${creditUsageEvent.chargedMicroCredits})::bigint`.mapWith(BigInt);

  return db
    .select({
      userId: creditUsageEvent.userId,
      userName: user.name,
      eventCount: count(),
      chargedMicroCredits,
    })
    .from(creditUsageEvent)
    .innerJoin(creditAccount, eq(creditAccount.id, creditUsageEvent.creditAccountId))
    .leftJoin(user, eq(user.id, creditUsageEvent.userId))
    .where(eq(creditAccount.organizationId, organizationId))
    .groupBy(creditUsageEvent.userId, user.name)
    .orderBy(desc(chargedMicroCredits));
}

interface ChargeBreakdown {
  costNanoUsd: bigint;
  actualCostNanoUsd: bigint;
  chargedMicroCredits: bigint;
  markupBps: number;
}

/** Uncached input is derived, not provider-reported, so the margin breakdown always matches what was billed. */
export function computeCharge({
  pricing,
  billableInputTokens,
  billableOutputTokens,
  cacheReadTokens,
  cacheWriteTokens,
}: {
  pricing: Extract<AiModelPricing, { kind: 'token' }>;
  billableInputTokens: number;
  billableOutputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}): ChargeBreakdown {
  const nanoUsdPerInputToken = BigInt(pricing.nanoUsdPerInputToken);
  const nanoUsdPerOutputToken = BigInt(pricing.nanoUsdPerOutputToken);
  const nanoUsdPerCacheReadToken = BigInt(
    pricing.nanoUsdPerCacheReadToken ?? pricing.nanoUsdPerInputToken,
  );
  const nanoUsdPerCacheWriteToken = BigInt(
    pricing.nanoUsdPerCacheWriteToken ?? pricing.nanoUsdPerInputToken,
  );
  const markupBps = pricing.markupBps ?? config.creditMarkupBps;

  const billableInput = BigInt(billableInputTokens);
  const billableOutput = BigInt(billableOutputTokens);
  const cacheRead = BigInt(cacheReadTokens);
  const cacheWrite = BigInt(cacheWriteTokens);

  // Users pay list price as if nothing were cached.
  const costNanoUsd = billableInput * nanoUsdPerInputToken + billableOutput * nanoUsdPerOutputToken;
  const chargedMicroCredits = ceilDiv(costNanoUsd * BigInt(markupBps), 10_000n);

  const uncachedInput = billableInput - cacheRead - cacheWrite;
  const actualCostNanoUsd =
    uncachedInput * nanoUsdPerInputToken +
    cacheRead * nanoUsdPerCacheReadToken +
    cacheWrite * nanoUsdPerCacheWriteToken +
    billableOutput * nanoUsdPerOutputToken;

  return { costNanoUsd, actualCostNanoUsd, chargedMicroCredits, markupBps };
}

/** Rounds up, in the platform's favour. */
export function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

// Detects "already applied" without a read-then-check race.
const isIdempotencyKeyConflict = isUniqueViolationError;
