import { z } from 'zod';
import { isValidCronExpression } from './cron';

// `kind` lets further trigger kinds be added without a migration.
const manualTriggerConfigSchema = z.object({
  kind: z.literal('manual'),
});

const scheduleTriggerConfigSchema = z.object({
  kind: z.literal('schedule'),
  // 5-field cron, no seconds.
  cron: z.string().refine(isValidCronExpression, { message: 'Invalid cron expression' }),
  // IANA name, so the schedule never depends on server-local time.
  timezone: z.string().refine((timezone) => Intl.supportedValuesOf('timeZone').includes(timezone), {
    message: 'Invalid timezone',
  }),
});

export const triggerConfigSchema = z.discriminatedUnion('kind', [
  manualTriggerConfigSchema,
  scheduleTriggerConfigSchema,
]);
export type TriggerConfig = z.infer<typeof triggerConfigSchema>;

export const WORKFLOW_PROMPT_MAX_LENGTH = 30_000;

export const agentConfigSchema = z.object({
  agentId: z.string().min(1),
  prompt: z.string().min(1).max(WORKFLOW_PROMPT_MAX_LENGTH),
});
export type AgentConfig = z.infer<typeof agentConfigSchema>;

export const WORKFLOW_TOOLS = [
  'placeholder', // Placeholder for future tools
] as const;
export type WorkflowTool = (typeof WORKFLOW_TOOLS)[number];

export const toolConfigSchema = z.object({
  tool: z.enum(WORKFLOW_TOOLS),
  input: z.string(),
});
export type ToolConfig = z.infer<typeof toolConfigSchema>;

export const CONDITION_OPERATORS = [
  'equals',
  'notEquals',
  'contains',
  'isEmpty',
  'isNotEmpty',
] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

export const conditionConfigSchema = z.object({
  left: z.string(),
  operator: z.enum(CONDITION_OPERATORS),
  right: z.string().optional(),
});
export type ConditionConfig = z.infer<typeof conditionConfigSchema>;

export const transformConfigSchema = z.object({
  template: z.string(),
});
export type TransformConfig = z.infer<typeof transformConfigSchema>;

const teamMemberSchema = z.object({
  agentId: z.string().min(1),
  // Empty falls back to the member's agent name.
  role: z.string(),
});

const delegateTeamConfigSchema = z.object({
  mode: z.literal('delegate'),
  leadAgentId: z.string().min(1),
  prompt: z.string().min(1).max(WORKFLOW_PROMPT_MAX_LENGTH), // template, {{input}} supported
  members: z.array(teamMemberSchema).min(1).max(5),
});

export const teamConfigSchema = z.discriminatedUnion('mode', [delegateTeamConfigSchema]);
export type TeamConfig = z.infer<typeof teamConfigSchema>;
