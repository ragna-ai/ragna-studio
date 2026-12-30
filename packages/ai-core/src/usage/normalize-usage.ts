import { logger } from '@repo/logger';
import type { generateText } from 'ai';
import { languageProviderIdSchema } from '../providers/provider-ids';
import type { LanguageProviderId } from '../providers/provider-ids';

type UsageStep = Awaited<ReturnType<typeof generateText>>['steps'][number];

// Unverified providers are still charged, but log a warning so they don't silently undercharge.
const VERIFIED_PROVIDERS: Record<LanguageProviderId, boolean> = {
  anthropic: true,
  openai: true,
  'google-genai': true,
  'google-vertex': true,
  mistral: false,
  'local-llm': false,
};

function isVerifiedProvider(provider: string): boolean {
  const parsed = languageProviderIdSchema.safeParse(provider);
  return parsed.success && VERIFIED_PROVIDERS[parsed.data];
}

export interface NormalizedUsage {
  billableInputTokens: number;
  billableOutputTokens: number;
  inputTokens: number;
  outputTokens: number;
  /** Already included in outputTokens, for display only. */
  reasoningTokens: number;
  /** For margin analytics only, never charged. */
  noCacheInputTokens: number;
  /** For margin analytics only, never charged. */
  cacheReadTokens: number;
  /** For margin analytics only, never charged. */
  cacheWriteTokens: number;
}

function sumSteps(steps: readonly UsageStep[], select: (step: UsageStep) => number | undefined) {
  return steps.reduce((total, step) => total + (select(step) ?? 0), 0);
}

/** `inputTokens` already includes cache reads and writes for verified providers, and `reasoningTokens` is part of `outputTokens`: never add either when charging. */
export function normalizeUsage(provider: string, steps: readonly UsageStep[]): NormalizedUsage {
  if (!isVerifiedProvider(provider)) {
    logger.warn(
      `normalizeUsage: unverified provider "${provider}"; trusting usage.inputTokens as already cache-inclusive`,
    );
  }

  const inputTokens = sumSteps(steps, (step) => step.usage.inputTokens);
  const outputTokens = sumSteps(steps, (step) => step.usage.outputTokens);
  const reasoningTokens = sumSteps(steps, (step) => step.usage.outputTokenDetails.reasoningTokens);
  const noCacheInputTokens = sumSteps(steps, (step) => step.usage.inputTokenDetails.noCacheTokens);
  const cacheReadTokens = sumSteps(steps, (step) => step.usage.inputTokenDetails.cacheReadTokens);
  const cacheWriteTokens = sumSteps(steps, (step) => step.usage.inputTokenDetails.cacheWriteTokens);

  return {
    billableInputTokens: inputTokens,
    billableOutputTokens: outputTokens,
    inputTokens,
    outputTokens,
    reasoningTokens,
    noCacheInputTokens,
    cacheReadTokens,
    cacheWriteTokens,
  };
}
