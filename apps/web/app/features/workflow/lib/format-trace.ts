import type { WorkflowTokenUsage } from '@repo/workflow';

const MS_PER_SECOND = 1000;

export function formatDurationMs(durationMs: number): string {
  if (durationMs < MS_PER_SECOND) {
    return `${durationMs}ms`;
  }
  return `${(durationMs / MS_PER_SECOND).toFixed(1)}s`;
}

export function tokenUsageTotal(
  usage: WorkflowTokenUsage | undefined,
): number | undefined {
  if (!usage) return undefined;
  return usage.totalTokens ?? sumKnownTokenCounts(usage);
}

function sumKnownTokenCounts(usage: WorkflowTokenUsage): number | undefined {
  if (usage.inputTokens === undefined && usage.outputTokens === undefined) {
    return undefined;
  }
  return (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
}

export function humanizeToolName(toolName: string): string {
  const words = toolName
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
