import { z } from 'zod';
import { hasValidSchema, primaryIdSchema } from '~/lib/schema';

const optionalChatIdSchema = z.object({
  chatId: primaryIdSchema.optional(),
});

const agentIdSchema = z.object({
  agentId: primaryIdSchema,
});

const workflowIdSchema = z.object({
  workflowId: primaryIdSchema,
});

const workflowRunIdSchema = z.object({
  workflowId: primaryIdSchema,
  runId: primaryIdSchema,
});

const socialPostIdSchema = z.object({
  postId: primaryIdSchema,
});

const datasetIdSchema = z.object({
  datasetId: primaryIdSchema,
});

const documentIdSchema = z.object({
  documentId: primaryIdSchema,
});

const taskIdSchema = z.object({
  taskId: primaryIdSchema,
});

// threadId is an optional route segment (apps/web/app/pages/mail/[[threadId]].vue,
// shared by /mail and /mail/:threadId to avoid remounting the page on
// thread-open - see that file's comment), so absence is valid too.
const emailThreadIdSchema = z.object({
  threadId: primaryIdSchema.optional(),
});

const emailDraftIdSchema = z.object({
  draftId: primaryIdSchema,
});

export const hasValidOptionalChatId = (params: unknown) =>
  hasValidSchema(optionalChatIdSchema, params);

export const hasValidAgentId = (params: unknown) =>
  hasValidSchema(agentIdSchema, params);

export const hasValidWorkflowId = (params: unknown) =>
  hasValidSchema(workflowIdSchema, params);

export const hasValidWorkflowRunId = (params: unknown) =>
  hasValidSchema(workflowRunIdSchema, params);

export const hasValidSocialPostId = (params: unknown) =>
  hasValidSchema(socialPostIdSchema, params);

export const hasValidDatasetId = (params: unknown) =>
  hasValidSchema(datasetIdSchema, params);

export const hasValidDocumentId = (params: unknown) =>
  hasValidSchema(documentIdSchema, params);

export const hasValidTaskId = (params: unknown) =>
  hasValidSchema(taskIdSchema, params);

export const hasValidOptionalEmailThreadId = (params: unknown) =>
  hasValidSchema(emailThreadIdSchema, params);

export const hasValidEmailDraftId = (params: unknown) =>
  hasValidSchema(emailDraftIdSchema, params);
