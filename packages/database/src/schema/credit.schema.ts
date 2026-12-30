import { bigint, index, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import type { AiModelPricing } from './aimodel.schema';
import { aiModel } from './aimodel.schema';
import { primaryIdColumn, timestamps } from './common.schema';
import { organization } from './organization.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

export const creditLedgerKinds = ['grant', 'usage', 'refund', 'adjustment'] as const;
export type CreditLedgerKind = (typeof creditLedgerKinds)[number];

export const creditUsageFeatures = ['chat', 'workflow', 'team', 'task'] as const;
export type CreditUsageFeature = (typeof creditUsageFeatures)[number];

export const creditUsageSources = ['measured', 'estimated'] as const;
export type CreditUsageSource = (typeof creditUsageSources)[number];

export const creditAccount = pgTable('credit_accounts', {
  id: primaryIdColumn,
  organizationId: text('organization_id')
    .notNull()
    .unique()
    .references(() => organization.id, { onDelete: 'cascade' }),
  // Cache of the ledger sum, so the spend gate is one indexed read. May go negative.
  balanceMicroCredits: bigint('balance_micro_credits', { mode: 'bigint' }).notNull().default(0n),
  ...timestamps,
});

export type CreditAccount = typeof creditAccount.$inferSelect;
export type NewCreditAccount = typeof creditAccount.$inferInsert;

/** Model names are denormalised so history survives a rename or delete. Never join `ai_models` for display. */
export const creditUsageEvent = pgTable(
  'credit_usage_events',
  {
    id: primaryIdColumn,
    creditAccountId: text('credit_account_id')
      .notNull()
      .references(() => creditAccount.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    // For per-member breakdowns.
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    aiModelId: text('ai_model_id').references(() => aiModel.id, { onDelete: 'set null' }),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    modelDisplayName: text('model_display_name').notNull(),
    feature: text('feature').notNull().$type<CreditUsageFeature>(),
    // Not an FK, so history survives deletion of the referenced entity.
    refType: text('ref_type'),
    refId: text('ref_id'),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    // Already included in outputTokens: adding it would double-charge.
    reasoningTokens: integer('reasoning_tokens'),
    cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
    cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
    // What was actually charged.
    billableInputTokens: integer('billable_input_tokens').notNull(),
    billableOutputTokens: integer('billable_output_tokens').notNull(),
    // Snapshot, so a later price change never rewrites history.
    unitPrices: jsonb('unit_prices').notNull().$type<AiModelPricing>(),
    markupBps: integer('markup_bps').notNull(),
    costNanoUsd: bigint('cost_nano_usd', { mode: 'bigint' }).notNull(),
    actualCostNanoUsd: bigint('actual_cost_nano_usd', { mode: 'bigint' }).notNull(),
    chargedMicroCredits: bigint('charged_micro_credits', { mode: 'bigint' }).notNull(),
    durationMs: integer('duration_ms'),
    // 'estimated' means counted with a tokenizer because the provider reported no usage.
    usageSource: text('usage_source').notNull().default('measured').$type<CreditUsageSource>(),
    ...timestamps,
  },
  (table) => [
    index('creditUsageEvent_creditAccountId_idx').on(table.creditAccountId),
    index('creditUsageEvent_workspaceId_idx').on(table.workspaceId),
  ],
);

export type CreditUsageEvent = typeof creditUsageEvent.$inferSelect;
export type NewCreditUsageEvent = typeof creditUsageEvent.$inferInsert;

/** Append-only. The stored balance makes corruption easy to spot. */
export const creditLedger = pgTable(
  'credit_ledger',
  {
    id: primaryIdColumn,
    creditAccountId: text('credit_account_id')
      .notNull()
      .references(() => creditAccount.id, { onDelete: 'cascade' }),
    // Negative for `usage`, positive for `grant` / `refund`.
    amountMicroCredits: bigint('amount_micro_credits', { mode: 'bigint' }).notNull(),
    kind: text('kind').notNull().$type<CreditLedgerKind>(),
    // For debugging only.
    usageEventId: text('usage_event_id').references(() => creditUsageEvent.id, {
      onDelete: 'set null',
    }),
    // Double-charge guard: `<feature>:<callId>`, or `grant:<uuid>`.
    idempotencyKey: text('idempotency_key').notNull().unique(),
    balanceAfterMicroCredits: bigint('balance_after_micro_credits', {
      mode: 'bigint',
    }).notNull(),
    description: text('description'),
    ...timestamps,
  },
  (table) => [
    index('creditLedger_creditAccountId_createdAt_idx').on(table.creditAccountId, table.createdAt),
  ],
);

export type CreditLedger = typeof creditLedger.$inferSelect;
export type NewCreditLedger = typeof creditLedger.$inferInsert;
