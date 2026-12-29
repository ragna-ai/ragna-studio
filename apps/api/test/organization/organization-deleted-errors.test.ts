import { PROBLEM_CONTENT_TYPE } from '@repo/api-errors';
import { seedAuthenticatedUser, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';
import { organizationRequest } from './member-fixtures';

const organizationDeletedBodySchema = z.strictObject({
  type: z.literal('https://docs.ragna.io/errors/organization-deleted'),
  title: z.string(),
  status: z.number(),
  detail: z.string(),
});

beforeEach(async () => {
  await truncateAllTables();
});

describe('requests while the organization is deleted', () => {
  test('answer an organization-deleted problem and nothing else', async () => {
    const owner = await seedAuthenticatedUser();
    await organizationRequest(owner.cookieHeader, 'DELETE', '');

    const response = await app.request('/workspace', { headers: { cookie: owner.cookieHeader } });

    expect(response.status).toBe(StatusCodes.FORBIDDEN);
    expect(response.headers.get('content-type')).toContain(PROBLEM_CONTENT_TYPE);
    const problem = organizationDeletedBodySchema.parse(await response.json());
    expect(problem.title).toBe('Organization scheduled for deletion');
  });
});
