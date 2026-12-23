import { seedAuthenticatedUser, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import { app } from '../../src/app';
import { expectValidationProblem } from '../expect-validation-problem';

const MAX_PAGE_LIMIT = 100;

// The first route extends the shared pagination schema, the second uses it as is.
describe.each(['agent', 'workflow'])('page and page size of the %s list', (resource) => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  async function list(query: string) {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    return app.request(`/workspace/${workspaceId}/${resource}?${query}`, {
      headers: { cookie: cookieHeader },
    });
  }

  test.each([`limit=${MAX_PAGE_LIMIT}`, 'page=abc&limit=abc'])('accepts %s', async (query) => {
    const response = await list(query);

    expect(response.status).toBe(StatusCodes.OK);
  });

  test.each([
    [`limit=${MAX_PAGE_LIMIT + 1}`, '#/limit', 'too_big'],
    ['limit=0', '#/limit', 'too_small'],
    ['page=0', '#/page', 'too_small'],
  ] as const)('rejects %s', async (query, pointer, rule) => {
    const response = await list(query);

    await expectValidationProblem(response, { pointer, rule });
  });
});
