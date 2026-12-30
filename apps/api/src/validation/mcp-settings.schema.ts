import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { myzValidator } from '../utils/validator-wrapper';

/** Hand-written: McpIntegrationId isn't available as a zod enum. */
export const mcpAccessSchema = z.object({
  datasets: z.enum(['off', 'read', 'write']).optional(),
});

export const validMcpSettingsBody = myzValidator(
  'json',
  z.object({
    enabled: z.boolean(),
    access: mcpAccessSchema,
  }),
);

export const validCreateMcpConnectionBody = myzValidator(
  'json',
  z.object({
    clientId: z.string().min(1),
    workspaceId: primaryIdSchema,
  }),
);

export const validMcpConnectionIdParam = myzValidator(
  'param',
  z.object({
    connectionId: primaryIdSchema,
  }),
);
