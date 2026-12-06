import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

export const purgeOrganizationJobSchema = z.object({
  organizationId: primaryIdSchema,
});

export type PurgeOrganizationJobData = z.infer<typeof purgeOrganizationJobSchema>;

export const PURGE_ORGANIZATION_JOB = 'purge-organization-job';
