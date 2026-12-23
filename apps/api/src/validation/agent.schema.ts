import {
  AGENT_CONTEXT_MAX_LENGTH,
  AGENT_INSTRUCTIONS_MAX_LENGTH,
  agentMarkIconSchema,
  agentMarkToneSchema,
  agentToolGrantsSchema,
} from '@repo/ai';
import { agentSettingsSchema } from '@repo/database';
import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { AGENT_DESCRIPTION_MAX_LENGTH, AGENT_MEMORY_MAX_LENGTH } from '@repo/utils/field-schemas';
import { paginationSchema } from './pagination.schema';
import { myzValidator } from '../utils/validator-wrapper';

const AGENT_SEARCH_QUERY_MAX_LENGTH = 200;

export const validAgentListQuery = myzValidator(
  'query',
  paginationSchema.extend({
    searchQuery: z.string().trim().max(AGENT_SEARCH_QUERY_MAX_LENGTH).optional(),
  }),
);

export const validAgentIdParam = myzValidator(
  'param',
  z.object({
    agentId: primaryIdSchema,
  }),
);

export const validUnlockAgentQuery = myzValidator(
  'query',
  z.object({
    stopRuns: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  }),
);

export const validAgentFromTemplateBody = myzValidator(
  'json',
  z.object({
    templateId: primaryIdSchema,
  }),
);

export const validAgentMemoryBody = myzValidator(
  'json',
  z.object({
    content: z.string().max(AGENT_MEMORY_MAX_LENGTH),
  }),
);

// workspaceId comes from the path (validated by the workspace guard), never
// the body: a create can only ever land in the workspace it was posted to.
export const validCreateAgentBody = myzValidator(
  'json',
  z.strictObject({
    name: z.string().min(1).max(255),
    description: z.string().max(AGENT_DESCRIPTION_MAX_LENGTH).optional(),
    aiModelId: primaryIdSchema,
    systemPrompt: z.string().max(AGENT_INSTRUCTIONS_MAX_LENGTH),
    context: z.string().max(AGENT_CONTEXT_MAX_LENGTH).nullish(),
    toolGrants: agentToolGrantsSchema.optional(),
    defaultDatasetId: primaryIdSchema.nullish(),
    icon: agentMarkIconSchema.nullish(),
    tone: agentMarkToneSchema.nullish(),
    imageMediaId: primaryIdSchema.nullish(),
    settings: agentSettingsSchema,
  }),
);

// PATCH: every field is optional, only the ones sent are updated. Splits the
// old upsert endpoint's update half.
export const validUpdateAgentBody = myzValidator(
  'json',
  z
    .strictObject({
      name: z.string().min(1).max(255).optional(),
      description: z.string().max(AGENT_DESCRIPTION_MAX_LENGTH).optional(),
      aiModelId: primaryIdSchema.optional(),
      systemPrompt: z.string().max(AGENT_INSTRUCTIONS_MAX_LENGTH).optional(),
      context: z.string().max(AGENT_CONTEXT_MAX_LENGTH).nullish(),
      toolGrants: agentToolGrantsSchema.optional(),
      defaultDatasetId: primaryIdSchema.nullish(),
      icon: agentMarkIconSchema.nullish(),
      tone: agentMarkToneSchema.nullish(),
      imageMediaId: primaryIdSchema.nullish(),
      settings: agentSettingsSchema,
    })
    .refine((body) => Object.values(body).some((value) => value !== undefined), {
      message: 'At least one field to update is required',
    }),
);
