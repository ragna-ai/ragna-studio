import { workflowDefinitionSchema } from '@repo/workflow';
import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import {
  WORKFLOW_DESCRIPTION_MAX_LENGTH,
  WORKFLOW_RUN_INPUT_MAX_LENGTH,
} from '@repo/utils/field-schemas';
import { myzValidator } from '../utils/validator-wrapper';

export const validWorkflowIdParam = myzValidator(
  'param',
  z.object({
    workflowId: primaryIdSchema,
  }),
);

export const validWorkflowRunIdParam = myzValidator(
  'param',
  z.object({
    workflowId: primaryIdSchema,
    runId: primaryIdSchema,
  }),
);

export const validCreateWorkflowBody = myzValidator(
  'json',
  z.object({
    name: z.string().min(1).max(255),
    description: z.string().max(WORKFLOW_DESCRIPTION_MAX_LENGTH).optional(),
    definition: workflowDefinitionSchema,
  }),
);

export const validUpdateWorkflowBody = myzValidator(
  'json',
  z.object({
    name: z.string().min(1).max(255).optional(),
    description: z.string().max(WORKFLOW_DESCRIPTION_MAX_LENGTH).optional(),
    definition: workflowDefinitionSchema.optional(),
  }),
);

export const validRunWorkflowBody = myzValidator(
  'json',
  z.object({
    input: z.string().max(WORKFLOW_RUN_INPUT_MAX_LENGTH).optional(),
  }),
);
