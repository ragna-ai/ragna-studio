import type { generateText } from '@repo/ai';
import { logger } from '@repo/logger';
import type { WorkflowAgentTraceStep, WorkflowTokenUsage, WorkflowToolCall } from '@repo/workflow';

type GenerateTextResult = Awaited<ReturnType<typeof generateText>>;
export type GenerateTextSteps = GenerateTextResult['steps'];
export type GenerateTextStep = GenerateTextSteps[number];
type GenerateTextContentPart = GenerateTextStep['content'][number];
type GenerateTextUsage = GenerateTextResult['usage'];
type ToolErrorPart = Extract<GenerateTextContentPart, { type: 'tool-error' }>;

function isToolErrorPart(part: GenerateTextContentPart): part is ToolErrorPart {
  return part.type === 'tool-error';
}

function formatToolError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function toWorkflowUsage(usage: GenerateTextUsage): WorkflowTokenUsage {
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
  };
}

export type DelegateCallMeta = {
  calls?: WorkflowToolCall[];
  durationMs?: number;
  usage?: WorkflowTokenUsage;
};

/** `toolResults` omits errored calls, so those come from `content`. */
export function collectStepToolCalls(
  step: GenerateTextStep,
  delegateCallMetaByToolCallId: Map<string, DelegateCallMeta> | undefined,
): WorkflowToolCall[] {
  const outputByCallId = new Map(
    step.toolResults.map((result) => [result.toolCallId, result.output]),
  );
  const errorByCallId = new Map(
    step.content
      .filter(isToolErrorPart)
      .map((part) => [part.toolCallId, formatToolError(part.error)]),
  );

  return step.toolCalls.map((call) => {
    const meta = delegateCallMetaByToolCallId?.get(call.toolCallId);
    return {
      toolName: call.toolName,
      input: call.input,
      output: outputByCallId.get(call.toolCallId),
      error: errorByCallId.get(call.toolCallId),
      calls: meta?.calls,
      durationMs: meta?.durationMs,
      usage: meta?.usage,
    };
  });
}

/** Steps with neither text nor tool calls are dropped. */
export function collectTrace(
  steps: GenerateTextSteps,
  delegateCallMetaByToolCallId?: Map<string, DelegateCallMeta>,
): WorkflowAgentTraceStep[] {
  const trace: WorkflowAgentTraceStep[] = [];

  for (const step of steps) {
    const toolCalls = collectStepToolCalls(step, delegateCallMetaByToolCallId);
    const text = step.text.length > 0 ? step.text : undefined;
    if (text === undefined && toolCalls.length === 0) {
      continue;
    }
    trace.push({ text, usage: toWorkflowUsage(step.usage), toolCalls });
  }

  return trace;
}

export function logTraceStepDebug(
  scope: string,
  delegateCallMetaByToolCallId?: Map<string, DelegateCallMeta>,
): (step: GenerateTextStep) => void {
  return (step) => {
    const toolCalls = collectStepToolCalls(step, delegateCallMetaByToolCallId);
    const text = step.text.length > 0 ? step.text : undefined;
    if (text === undefined && toolCalls.length === 0) {
      return;
    }
    logger.debug(`Trace step: ${scope}`, {
      text,
      usage: toWorkflowUsage(step.usage),
      toolCalls,
    });
  };
}
