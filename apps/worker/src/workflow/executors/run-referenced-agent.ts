import type {
  AgentSettings,
  AiModelPricing,
  CreditSpendState,
  CreditUsageFeature,
} from '@repo/database';
import { getAgentByIdAndWorkspaceId } from '@repo/database';
import type { WorkflowAgentTraceStep, WorkflowTokenUsage } from '@repo/workflow';
import type { GenerateTextSteps } from '../../agents/agent-trace';
import { settleUsageCharge } from '../../agents/credit-gate';
import { runAgentUnattended } from '../../agents/unattended-agent';

export type AiModelRef = { provider: string; model: string; pricing: AiModelPricing | null };
type AgentSettingsRef = AgentSettings | null;

/** Stored definitions aren't re-validated, so old nodes may lack an agent. */
export function requireAgentId(agentId: string | undefined): string {
  if (!agentId) {
    throw new Error('Pick an agent for this node');
  }
  return agentId;
}

/** The declared return type omits the loaded `aiModel` relation. */
export function withAiModel<T>(record: T): T & { aiModel: AiModelRef } {
  return record as T & { aiModel: AiModelRef };
}

/** Also needs `settings`. */
export function withAgentConfig<T>(
  record: T,
): T & { aiModel: AiModelRef; settings: AgentSettingsRef } {
  return record as T & { aiModel: AiModelRef; settings: AgentSettingsRef };
}

export type ReferencedAgentRun = {
  text: string;
  trace: WorkflowAgentTraceStep[];
  usage: WorkflowTokenUsage;
};

export async function settleWorkflowUsage({
  spendState,
  workspaceId,
  userId,
  aiModelId,
  provider,
  steps,
  feature,
  runId,
  nodeId,
  callId,
  durationMs,
}: {
  spendState: CreditSpendState | null;
  workspaceId: string;
  userId: string;
  aiModelId: string;
  provider: string;
  steps: GenerateTextSteps;
  feature: CreditUsageFeature;
  /** 'agent', 'lead', or the toolCallId of a member call: stable across retries. */
  runId: string;
  nodeId: string;
  callId: string;
  durationMs: number;
}): Promise<void> {
  await settleUsageCharge({
    spendState,
    workspaceId,
    userId,
    aiModelId,
    provider,
    steps,
    durationMs,
    charge: {
      feature,
      refType: 'workflowRun',
      refId: runId,
      idempotencyKey: `workflow:${runId}:${nodeId}:${callId}`,
    },
  });
}

/** Same instructions, tools and settings as chat. */
export async function runReferencedAgent({
  agentId,
  userId,
  workspaceId,
  prompt,
  runId,
  nodeId,
  callId,
  feature,
}: {
  agentId: string;
  userId: string;
  workspaceId: string;
  prompt: string;
  runId: string;
  nodeId: string;
  callId: string;
  feature: CreditUsageFeature;
}): Promise<ReferencedAgentRun> {
  const agentRecord = await getAgentByIdAndWorkspaceId({ agentId, workspaceId });
  if (!agentRecord) {
    throw new Error(`Agent "${agentId}" not found in this workspace`);
  }

  return runAgentUnattended({
    agentId,
    workspaceId,
    userId,
    config: {
      aiModelId: agentRecord.aiModelId,
      systemPrompt: agentRecord.systemPrompt,
      context: agentRecord.context,
      toolGrants: agentRecord.toolGrants,
      defaultDatasetId: agentRecord.defaultDatasetId,
      settings: agentRecord.settings,
    },
    prompt,
    charge: {
      feature,
      refType: 'workflowRun',
      refId: runId,
      idempotencyKey: `workflow:${runId}:${nodeId}:${callId}`,
    },
    // A plan-executing agent can exhaust the chat step budget.
    maxSteps: 15,
    logLabel: `agent "${agentRecord.name}"`,
  });
}
