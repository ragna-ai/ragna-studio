import type {
  TriggerConfig,
  WorkflowDefinition,
  WorkflowNode,
} from '@repo/workflow';
import { getNextCronOccurrences } from '@repo/workflow';
import type { WorkflowListItem } from '~/features/workflow/types';

export const MAX_LISTED_AGENTS = 3;

export interface ListedAgents {
  ids: string[];
  /** Agents beyond the ones listed. */
  hiddenCount: number;
}

function findTriggerConfig(
  definition: WorkflowDefinition | null,
): TriggerConfig | null {
  const trigger = definition?.nodes.find(
    (node): node is Extract<WorkflowNode, { type: 'trigger' }> =>
      node.type === 'trigger',
  );
  return trigger && 'kind' in trigger.data.config ? trigger.data.config : null;
}

/** What starts the workflow while it is published; a draft has no trigger yet. */
export function getPublishedTrigger(
  workflow: WorkflowListItem,
): TriggerConfig | null {
  return findTriggerConfig(workflow.publishedDefinition);
}

/** The next time the published schedule fires; null for drafts, manual and paused ones. */
export function getNextRunAt(workflow: WorkflowListItem): Date | null {
  const trigger = getPublishedTrigger(workflow);
  if (trigger?.kind !== 'schedule' || workflow.schedulePaused) {
    return null;
  }
  try {
    return getNextCronOccurrences(trigger.cron, trigger.timezone, 1)[0] ?? null;
  } catch {
    return null;
  }
}

export function listAgentIds(
  agentIds: readonly string[],
  limit = MAX_LISTED_AGENTS,
): ListedAgents {
  return {
    ids: agentIds.slice(0, limit),
    hiddenCount: Math.max(agentIds.length - limit, 0),
  };
}
