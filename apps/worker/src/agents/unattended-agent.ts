import type { AnyToolDefinition, ToolSet } from '@repo/ai';
import {
  buildAgentInstructions,
  buildAgentToolset,
  buildCloudDriveToolApproval,
  generateText,
  hasToolCall,
  stepCountIs,
  toAgentTools,
  toModelSettings,
  withCachedInstructions,
  withDefaultProviderOptions,
} from '@repo/ai';
import { getLanguageModel, normalizeUsage } from '@repo/ai-core';
import type { AgentVersionConfig, AiModelPricing } from '@repo/database';
import { computeCharge, getAiModelById } from '@repo/database';
import type { WorkflowAgentTraceStep, WorkflowTokenUsage } from '@repo/workflow';
import type { GenerateTextStep, GenerateTextSteps } from './agent-trace';
import { collectTrace, logTraceStepDebug, toWorkflowUsage } from './agent-trace';
import type { UsageCharge } from './credit-gate';
import { gateCreditSpend, settleUsageCharge } from './credit-gate';

export interface UnattendedAgentProgress {
  trace: WorkflowAgentTraceStep[];
  usage: UnattendedAgentUsage;
}

export interface UnattendedAgentUsage {
  inputTokens: number;
  outputTokens: number;
  /** Zero while credits are off. */
  microCredits: bigint;
}

export interface UnattendedAgentRun {
  agentId: string;
  workspaceId: string;
  userId: string;
  /** Never read from the live agent row. */
  config: AgentVersionConfig;
  /** Absent for live use. */
  pinnedKnowledgeFileIds?: readonly string[];
  prompt: string;
  charge: UsageCharge;
  maxSteps: number;
  abortSignal?: AbortSignal;
  /** Ends the loop after a step that calls this tool. */
  stopAfterToolName?: string;
  /** Added next to the granted tools. */
  extraToolDefinitions?: readonly AnyToolDefinition[];
  /** Approval-gated tools fail instead of running. */
  refuseApprovalTools?: boolean;
  writeToolNames?: ReadonlySet<string>;
  /** The tool waits for this. A throw ends the run. */
  onBeforeWrite?: () => Promise<void>;
  /** Task tools refuse to create tasks. */
  inTaskRun?: boolean;
  logLabel: string;
  /** Throw to stop the run. */
  beforeStep?: (progress: UnattendedAgentProgress) => Promise<void>;
  onStep?: (progress: UnattendedAgentProgress) => Promise<void>;
}

export interface UnattendedAgentResult {
  text: string;
  /** The step budget ran out while the agent still wanted tools. */
  hitStepLimit: boolean;
  trace: WorkflowAgentTraceStep[];
  usage: WorkflowTokenUsage;
}

function toApprovalRefusals(tools: ToolSet): ToolSet {
  const refused = Object.keys(buildCloudDriveToolApproval(tools));
  const refusals = refused.map((name): [string, ToolSet[string]] => [
    name,
    {
      ...tools[name],
      execute: async () => ({
        status: 'needs_approval',
        message: `${name} needs a person's approval, which a task run cannot ask for. Describe what you wanted to do in your summary. Nothing was changed.`,
      }),
    },
  ]);
  return { ...tools, ...Object.fromEntries(refusals) };
}

function withWriteMarker({
  tools,
  writeToolNames,
  onBeforeWrite,
}: {
  tools: ToolSet;
  writeToolNames: ReadonlySet<string>;
  onBeforeWrite: () => Promise<void>;
}): ToolSet {
  const entries = Object.entries(tools).map(([name, definition]): [string, ToolSet[string]] => {
    const execute = definition.execute;
    if (!writeToolNames.has(name) || !execute) return [name, definition];
    return [
      name,
      {
        ...definition,
        execute: async (...args: Parameters<typeof execute>) => {
          await onBeforeWrite();
          return execute(...args);
        },
      },
    ];
  });
  return Object.fromEntries(entries);
}

function sumUsage({
  model,
  steps,
}: {
  model: { provider: string; pricing: AiModelPricing | null };
  steps: GenerateTextSteps;
}): UnattendedAgentUsage {
  const usage = normalizeUsage(model.provider, steps);
  const microCredits =
    model.pricing?.kind === 'token'
      ? computeCharge({ pricing: model.pricing, ...usage }).chargedMicroCredits
      : 0n;
  return { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, microCredits };
}

/** The charge settles even when the run throws. */
export async function runAgentUnattended(
  input: UnattendedAgentRun,
): Promise<UnattendedAgentResult> {
  const { agentId, workspaceId, userId, config: agentConfig } = input;

  const aiModel = await getAiModelById({ aiModelId: agentConfig.aiModelId });
  if (!aiModel) {
    throw new Error(`AI model "${agentConfig.aiModelId}" not found`);
  }

  const spendState = await gateCreditSpend({ workspaceId, pricing: aiModel.pricing });

  const { instructions, knowledgeScope } = await buildAgentInstructions({
    agentId,
    workspaceId,
    toolIds: agentConfig.toolGrants.map((grant) => grant.id),
    systemPrompt: agentConfig.systemPrompt,
    context: agentConfig.context,
    defaultDatasetId: agentConfig.defaultDatasetId,
    pinnedKnowledgeFileIds: input.pinnedKnowledgeFileIds,
  });

  const toolContext = {
    userId,
    agentId,
    workspaceId,
    // Already in the worker, so media tools render inline.
    runsInWorker: true,
    knowledgeScope,
    inTaskRun: input.inTaskRun,
  };
  const extraDefinitions = input.extraToolDefinitions ?? [];
  const grantedTools = buildAgentToolset(agentConfig.toolGrants, toolContext);
  const extraTools = toAgentTools(extraDefinitions, {
    toolContext: { userId, workspaceId, origin: 'agent' },
    logFields: { agentId },
  });
  const writeToolNames = input.writeToolNames ?? new Set<string>();
  const writeMarker: { failed: boolean; error?: unknown } = { failed: false };
  const { onBeforeWrite } = input;
  const markedTools = onBeforeWrite
    ? withWriteMarker({
        tools: { ...grantedTools, ...extraTools },
        writeToolNames,
        onBeforeWrite: async () => {
          try {
            await onBeforeWrite();
          } catch (error) {
            writeMarker.failed = true;
            writeMarker.error = error;
            throw error;
          }
        },
      })
    : { ...grantedTools, ...extraTools };
  const tools = input.refuseApprovalTools ? toApprovalRefusals(markedTools) : markedTools;

  const progressOf = (steps: GenerateTextSteps): UnattendedAgentProgress => ({
    trace: collectTrace(steps),
    usage: sumUsage({ model: aiModel, steps }),
  });

  const finishedSteps: GenerateTextStep[] = [];
  const logStep = logTraceStepDebug(input.logLabel);
  const modelSettings = toModelSettings(agentConfig.settings);
  const startedAt = Date.now();

  try {
    const result = await generateText({
      model: getLanguageModel({ provider: aiModel.provider, model: aiModel.model }),
      instructions: withCachedInstructions(instructions),
      prompt: input.prompt,
      providerOptions: withDefaultProviderOptions(),
      tools,
      temperature: modelSettings.temperature,
      maxOutputTokens: modelSettings.maxOutputTokens,
      reasoning: modelSettings.reasoning,
      abortSignal: input.abortSignal,
      stopWhen: [
        stepCountIs(input.maxSteps),
        ...(input.stopAfterToolName ? [hasToolCall(input.stopAfterToolName)] : []),
      ],
      prepareStep: async ({ steps }) => {
        if (writeMarker.failed) throw writeMarker.error;
        await input.beforeStep?.(progressOf(steps));
        return undefined;
      },
      onStepFinish: async (step) => {
        logStep(step);
        finishedSteps.push(step);
        await input.onStep?.(progressOf(finishedSteps));
      },
    });

    if (writeMarker.failed) throw writeMarker.error;

    return {
      text: result.text,
      hitStepLimit: result.steps.length >= input.maxSteps && result.finishReason === 'tool-calls',
      trace: collectTrace(result.steps),
      usage: toWorkflowUsage(result.usage),
    };
  } finally {
    await settleUsageCharge({
      spendState,
      workspaceId,
      userId,
      aiModelId: agentConfig.aiModelId,
      provider: aiModel.provider,
      steps: finishedSteps,
      charge: input.charge,
      durationMs: Date.now() - startedAt,
    });
  }
}
