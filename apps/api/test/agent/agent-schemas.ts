import * as z from 'zod';

const userReferenceSchema = z.strictObject({ id: z.string(), name: z.string() });

export const lockSchema = z.strictObject({
  versionId: z.string(),
  versionNumber: z.number(),
  lockedBy: userReferenceSchema.nullable(),
  lockedAt: z.iso.datetime(),
  approval: z
    .strictObject({ approvedBy: userReferenceSchema.nullable(), approvedAt: z.iso.datetime() })
    .nullable(),
});

export const lockActionsSchema = z.strictObject({
  canLock: z.boolean(),
  canUnlock: z.boolean(),
  canApprove: z.boolean(),
  canRevoke: z.boolean(),
});

export const toolGrantsSchema = z.array(
  z.union([
    z.strictObject({ id: z.string() }),
    z.strictObject({ id: z.string(), access: z.enum(['read', 'write']) }),
  ]),
);

export const agentSchema = z.strictObject({
  id: z.string(),
  userId: z.string(),
  workspaceId: z.string(),
  aiModelId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  systemPrompt: z.string(),
  context: z.string().nullable(),
  toolGrants: toolGrantsSchema,
  defaultDatasetId: z.string().nullable(),
  icon: z.string().nullable(),
  tone: z.string().nullable(),
  imageUrl: z.string().nullable(),
  imageMediaId: z.string().nullable(),
  settings: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});

const aiModelSchema = z.strictObject({
  id: z.string(),
  provider: z.string(),
  model: z.string(),
  modality: z.string(),
  family: z.string(),
  size: z.string(),
  displayName: z.string(),
  description: z.string(),
  capabilities: z.record(z.string(), z.unknown()),
  meta: z.record(z.string(), z.unknown()),
  pricing: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});

export const agentDetailSchema = agentSchema.extend({
  aiModel: aiModelSchema,
  lock: lockSchema.nullable(),
  lockActions: lockActionsSchema,
});

// The list selects a narrower column set.
export const agentListItemSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  toolGrants: toolGrantsSchema,
  icon: z.string().nullable(),
  tone: z.string().nullable(),
  imageUrl: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  aiModel: z.strictObject({ provider: z.string(), model: z.string(), displayName: z.string() }),
  lock: lockSchema.nullable(),
});

export const agentResponseSchema = z.strictObject({ agent: agentSchema });
export const agentDetailResponseSchema = z.strictObject({ agent: agentDetailSchema });
export const agentListResponseSchema = z.strictObject({
  agents: z.array(agentListItemSchema),
  meta: z.strictObject({ totalCount: z.number() }),
});
export const agentMemoryResponseSchema = z.strictObject({
  memory: z.strictObject({ content: z.string() }),
});
export const agentImageUploadResponseSchema = z.strictObject({ mediaId: z.string() });
