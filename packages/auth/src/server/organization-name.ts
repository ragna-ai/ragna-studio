import { ORGANIZATION_NAME_MAX_LENGTH, organizationNameSchema } from '@repo/utils/field-schemas';
import { APIError } from 'better-auth/api';

interface OrganizationUpdate {
  organization: { name?: string };
}

interface TrimmedNameUpdate {
  data: { name: string };
}

/** The plugin only checks for a non-empty name, so the length rule is applied here. */
export async function validateOrganizationName({
  organization,
}: OrganizationUpdate): Promise<TrimmedNameUpdate | undefined> {
  if (organization.name === undefined) return;

  const name = organizationNameSchema.safeParse(organization.name);
  if (!name.success) {
    throw new APIError('BAD_REQUEST', {
      message: `An organization name of 1 to ${ORGANIZATION_NAME_MAX_LENGTH} characters is required.`,
    });
  }
  return { data: { name: name.data } };
}
