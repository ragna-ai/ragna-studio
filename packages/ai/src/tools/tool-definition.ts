import { logger } from '@repo/logger';
import type { ToolSet, UIMessageStreamWriter } from 'ai';
import { tool } from 'ai';
import * as z from 'zod';
import type { ToolAccess } from './agent-tool-catalog';

export type { ToolAccess };
export type ToolOrigin = 'agent' | 'mcp';

export interface ToolContext {
  userId: string;
  workspaceId: string;
  origin: ToolOrigin;
}

export interface ToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
}

export interface ToolFailure<Status extends string = string> {
  status: Status;
  /** Never contains a token or internal error text. */
  message: string;
}

/** Strict, so a success output with a `status` field isn't taken for a failure. */
export const toolFailureSchema = z.strictObject({ status: z.string(), message: z.string() });

/** Transient: announces a tool call before its result. */
export interface ToolUiEvent {
  type: `data-${string}`;
  data: unknown;
}

export type ToolOutput<OutputSchema extends z.ZodObject, FailureStatus extends string = never> =
  | z.infer<OutputSchema>
  | ToolFailure<FailureStatus>;

export interface ToolDefinition<
  InputSchema extends z.ZodObject,
  OutputSchema extends z.ZodObject,
  FailureStatus extends string = never,
> {
  name: string;
  description: string;
  inputSchema: InputSchema;
  /** JSON types only: MCP advertises it as JSON Schema. */
  outputSchema: OutputSchema;
  access: ToolAccess;
  annotations?: ToolAnnotations;
  /** Method syntax: bivariant params let differently typed definitions share one list type. */
  uiEvent?(input: z.infer<InputSchema>): ToolUiEvent;
  execute(
    input: z.infer<InputSchema>,
    ctx: ToolContext,
  ): Promise<ToolOutput<OutputSchema, FailureStatus>>;
}

export type AnyToolDefinition = ToolDefinition<z.ZodObject, z.ZodObject, string>;

export type ToolLogFields = Readonly<Record<string, string>>;

/** Replaces any thrown error so its text never reaches a client. */
export class ToolExecutionError extends Error {
  constructor(toolName: string) {
    super(`The ${toolName} tool failed unexpectedly. Continue without it or try again later.`);
    this.name = 'ToolExecutionError';
  }
}

/** `write` keeps all definitions. */
export function filterByAccess<Definition extends { access: ToolAccess }>(
  definitions: readonly Definition[],
  access: ToolAccess,
): Definition[] {
  return definitions.filter((definition) => access === 'write' || definition.access === 'read');
}

/** Thrown errors and schema mismatches are logged and replaced with `ToolExecutionError`. */
export async function executeTool<
  InputSchema extends z.ZodObject,
  OutputSchema extends z.ZodObject,
  FailureStatus extends string,
>(
  definition: ToolDefinition<InputSchema, OutputSchema, FailureStatus>,
  input: z.infer<InputSchema>,
  ctx: ToolContext,
  logFields: ToolLogFields = {},
): Promise<ToolOutput<OutputSchema, FailureStatus>> {
  const logFailure = (error: unknown) =>
    logger.error(`Tool ${definition.name} failed`, {
      tool: definition.name,
      origin: ctx.origin,
      userId: ctx.userId,
      workspaceId: ctx.workspaceId,
      ...logFields,
      error,
    });

  let output: ToolOutput<OutputSchema, FailureStatus>;
  try {
    output = await definition.execute(input, ctx);
  } catch (error) {
    logFailure(error);
    throw new ToolExecutionError(definition.name);
  }

  const parsed = definition.outputSchema.or(toolFailureSchema).safeParse(output);
  if (!parsed.success) {
    logFailure(parsed.error.issues);
    throw new ToolExecutionError(definition.name);
  }
  return parsed.data as ToolOutput<OutputSchema, FailureStatus>;
}

export interface AgentToolsOptions {
  toolContext: ToolContext;
  /** Absent where no chat UI listens. */
  writer?: UIMessageStreamWriter;
  logFields?: ToolLogFields;
}

export function toAgentTools(
  definitions: readonly AnyToolDefinition[],
  { toolContext, writer, logFields }: AgentToolsOptions,
): ToolSet {
  const entries = definitions.map((definition): [string, ToolSet[string]] => [
    definition.name,
    tool({
      description: definition.description,
      inputSchema: definition.inputSchema,
      outputSchema: definition.outputSchema.or(toolFailureSchema),
      execute: (input) => {
        const event = definition.uiEvent?.(input);
        if (event && writer) {
          writer.write({ type: event.type, data: event.data, transient: true });
        }
        return executeTool(definition, input, toolContext, logFields);
      },
    }),
  ]);
  return Object.fromEntries(entries);
}
