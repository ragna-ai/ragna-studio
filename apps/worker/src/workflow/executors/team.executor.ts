import {
  buildAgentInstructions,
  buildAgentToolset,
  generateText,
  stepCountIs,
  tool,
  toModelSettings,
  withCachedInstructions,
  withDefaultProviderOptions,
  z,
} from '@repo/ai';
import { getLanguageModel } from '@repo/ai-core';
import type { ToolSet } from '@repo/ai';
import type { AiModelPricing } from '@repo/database';
import { getAgentByIdAndWorkspaceId } from '@repo/database';
import type { TeamConfig } from '@repo/workflow';
import { resolveTemplate } from '@repo/workflow';
import type { DelegateCallMeta } from '../../agents/agent-trace';
import { collectTrace, logTraceStepDebug } from '../../agents/agent-trace';
import {
  gateCreditSpend,
  InsufficientCreditsError,
  ModelNotChargeableError,
} from '../../agents/credit-gate';
import {
  requireAgentId,
  runReferencedAgent,
  settleWorkflowUsage,
  withAiModel,
} from './run-referenced-agent';
import type { Executor, ExecutorContext } from './types';

type ResolvedMember = {
  agentId: string;
  role: string;
  name: string;
};

async function resolveMembers(
  members: TeamConfig['members'],
  ctx: ExecutorContext,
): Promise<ResolvedMember[]> {
  return Promise.all(
    members.map(async (member) => {
      const agentRecord = await getAgentByIdAndWorkspaceId({
        agentId: member.agentId,
        workspaceId: ctx.workspaceId,
      });
      if (!agentRecord) {
        throw new Error(`Agent "${member.agentId}" not found in this workspace`);
      }
      return { agentId: member.agentId, role: member.role, name: agentRecord.name };
    }),
  );
}

// A suffix breaks collisions, as one agent can be a member twice.
function slugifyAgentName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function assignToolNames(members: ResolvedMember[]): string[] {
  const usedSlugs = new Set<string>();

  return members.map((member) => {
    const baseSlug = slugifyAgentName(member.name) || 'member';
    let slug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}_${suffix}`;
      suffix += 1;
    }
    usedSlugs.add(slug);
    return `delegate_to_${slug}`;
  });
}

// Roster and delegation protocol.
function buildTeamBriefing(members: ResolvedMember[]): string {
  // The role may be empty.
  const roster = members
    .map((member) => (member.role ? `- ${member.name}: ${member.role}` : `- ${member.name}`))
    .join('\n');

  return [
    'You lead a small team of specialist agents. Delegate work to them with',
    'the delegate_to_* tools; each tool routes to exactly one member.',
    '',
    'Team members:',
    roster,
    '',
    'Break the task into subtasks, delegate each to the member whose role',
    'fits it, and review what comes back. Re-delegate or refine if a report',
    'is incomplete. Once you are satisfied, write the final answer yourself',
    'instead of delegating it.',
  ].join('\n');
}

// A gate error would only become a 'tool-error' and degrade the run, so it also aborts the lead.
function buildDelegateTools(
  members: ResolvedMember[],
  toolNames: string[],
  ctx: ExecutorContext,
  nodeId: string,
  delegateCallMetaByToolCallId: Map<string, DelegateCallMeta>,
  abortController: AbortController,
  onCreditError: (error: InsufficientCreditsError | ModelNotChargeableError) => void,
): ToolSet {
  const entries = members.map((member, index) => {
    const toolName = toolNames[index];
    const delegateTool = tool({
      description: member.role
        ? `Delegate a task to ${member.name}. Role: ${member.role}`
        : `Delegate a task to ${member.name}.`,
      inputSchema: z.object({ task: z.string() }),
      execute: async ({ task }, { toolCallId }) => {
        const startedAt = Date.now();
        try {
          const { text, trace, usage } = await runReferencedAgent({
            agentId: member.agentId,
            userId: ctx.userId,
            workspaceId: ctx.workspaceId,
            prompt: task,
            runId: ctx.runId,
            nodeId,
            callId: toolCallId,
            feature: 'team',
          });
          const memberToolCalls = trace.flatMap((step) => step.toolCalls);
          delegateCallMetaByToolCallId.set(toolCallId, {
            calls: memberToolCalls.length > 0 ? memberToolCalls : undefined,
            durationMs: Date.now() - startedAt,
            usage,
          });
          return text;
        } catch (error) {
          if (
            error instanceof InsufficientCreditsError ||
            error instanceof ModelNotChargeableError
          ) {
            onCreditError(error);
            abortController.abort();
          }
          throw error;
        }
      },
    });
    return [toolName, delegateTool] as const;
  });

  return Object.fromEntries(entries);
}

type LeadSetup = {
  model: ReturnType<typeof getLanguageModel>;
  instructions: string;
  ownTools: ToolSet;
  modelSettings: ReturnType<typeof toModelSettings>;
  /** Plain values, needed to settle the lead's call. */
  aiModelId: string;
  provider: string;
  /** For the lead's own gate. */
  pricing: AiModelPricing | null;
};

async function resolveLead(
  leadAgentId: string,
  ctx: ExecutorContext,
  briefing: string,
): Promise<LeadSetup> {
  const agentRecord = await getAgentByIdAndWorkspaceId({
    agentId: leadAgentId,
    workspaceId: ctx.workspaceId,
  });
  if (!agentRecord) {
    throw new Error(`Agent "${leadAgentId}" not found in this workspace`);
  }
  const lead = withAiModel(agentRecord);
  const { instructions, knowledgeScope } = await buildAgentInstructions({
    agentId: leadAgentId,
    workspaceId: ctx.workspaceId,
    toolIds: lead.toolGrants.map((grant) => grant.id),
    systemPrompt: lead.systemPrompt,
    context: lead.context,
    defaultDatasetId: lead.defaultDatasetId,
  });

  return {
    model: getLanguageModel({ provider: lead.aiModel.provider, model: lead.aiModel.model }),
    instructions: `${instructions}\n\n${briefing}`,
    // So the lead can read its own data to plan.
    ownTools: buildAgentToolset(lead.toolGrants, {
      userId: ctx.userId,
      agentId: leadAgentId,
      workspaceId: ctx.workspaceId,
      // Downstream steps need the media, so tools render inline.
      runsInWorker: true,
      knowledgeScope,
    }),
    modelSettings: toModelSettings(lead.settings),
    aiModelId: lead.aiModelId,
    provider: lead.aiModel.provider,
    pricing: lead.aiModel.pricing,
  };
}

export const executeTeam: Executor = async (node, ctx) => {
  const config = node.data.config as TeamConfig;
  const leadAgentId = requireAgentId(config.leadAgentId);
  const prompt = resolveTemplate(config.prompt, ctx);

  const members = await resolveMembers(config.members, ctx);
  const toolNames = assignToolNames(members);
  const briefing = buildTeamBriefing(members);

  const { model, instructions, ownTools, modelSettings, aiModelId, provider, pricing } =
    await resolveLead(leadAgentId, ctx, briefing);

  // The lead's call is a separate spend with its own gate.
  const spendState = await gateCreditSpend({ workspaceId: ctx.workspaceId, pricing });

  const delegateCallMetaByToolCallId = new Map<string, DelegateCallMeta>();
  // Stops the lead looping over failing delegates and burning balance.
  const abortController = new AbortController();
  let creditError: InsufficientCreditsError | ModelNotChargeableError | undefined;
  const delegateTools = buildDelegateTools(
    members,
    toolNames,
    ctx,
    node.id,
    delegateCallMetaByToolCallId,
    abortController,
    (error) => {
      creditError = error;
    },
  );

  const startedAt = Date.now();
  let result: Awaited<ReturnType<typeof generateText>>;
  try {
    result = await generateText({
      model,
      instructions: withCachedInstructions(instructions),
      prompt,
      providerOptions: withDefaultProviderOptions(),
      // The delegate_to_ prefix prevents collisions.
      tools: { ...ownTools, ...delegateTools },
      // Worst case is large; quotas come with billing.
      stopWhen: stepCountIs(12),
      abortSignal: abortController.signal,
      onStepFinish: logTraceStepDebug('team lead', delegateCallMetaByToolCallId),
      temperature: modelSettings.temperature,
      maxOutputTokens: modelSettings.maxOutputTokens,
      reasoning: modelSettings.reasoning,
    });
  } catch (error) {
    // Surface the credit error, not an AbortError. Aborted runs are not charged.
    throw creditError ?? error;
  }

  await settleWorkflowUsage({
    spendState,
    workspaceId: ctx.workspaceId,
    userId: ctx.userId,
    aiModelId,
    provider,
    steps: result.steps,
    feature: 'team',
    runId: ctx.runId,
    nodeId: node.id,
    // Never collides with a toolCallId.
    callId: 'lead',
    durationMs: Date.now() - startedAt,
  });

  const trace = collectTrace(result.steps, delegateCallMetaByToolCallId);

  return { output: result.text, trace: trace.length > 0 ? trace : undefined };
};
