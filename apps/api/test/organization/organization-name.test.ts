import { db } from '@repo/database';
import { seedAuthenticatedUser, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import { activeOrganizationId, postOrganizationRoute } from './invitation-fixtures';

beforeEach(async () => {
  await truncateAllTables();
});

async function seedOwner() {
  const owner = await seedAuthenticatedUser();
  const organizationId = await activeOrganizationId(owner.cookieHeader);
  return { ...owner, organizationId };
}

async function organizationOf(organizationId: string) {
  return db.query.organization.findFirst({ where: { id: organizationId } });
}

describe('POST /auth/organization/update name', () => {
  test('stores a name of 100 characters', async () => {
    const { cookieHeader, organizationId } = await seedOwner();
    const name = 'a'.repeat(100);

    const response = await postOrganizationRoute(cookieHeader, 'update', { data: { name } });

    expect(response.status).toBe(StatusCodes.OK);
    expect((await organizationOf(organizationId))?.name).toBe(name);
  });

  test('stores the name trimmed', async () => {
    const { cookieHeader, organizationId } = await seedOwner();

    const response = await postOrganizationRoute(cookieHeader, 'update', {
      data: { name: '  Acme  ' },
    });

    expect(response.status).toBe(StatusCodes.OK);
    expect((await organizationOf(organizationId))?.name).toBe('Acme');
  });

  test.each([
    ['a blank name', '   '],
    ['a name of 101 characters', 'a'.repeat(101)],
  ])('rejects %s and keeps the stored one', async (_label, name) => {
    const { cookieHeader, organizationId } = await seedOwner();
    const stored = await organizationOf(organizationId);

    const response = await postOrganizationRoute(cookieHeader, 'update', { data: { name } });

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    expect((await organizationOf(organizationId))?.name).toBe(stored?.name);
  });

  test('accepts an update without a name', async () => {
    const { cookieHeader, organizationId } = await seedOwner();
    const stored = await organizationOf(organizationId);
    const logo = 'https://example.com/logo.png';

    const response = await postOrganizationRoute(cookieHeader, 'update', { data: { logo } });

    expect(response.status).toBe(StatusCodes.OK);
    const updated = await organizationOf(organizationId);
    expect(updated?.name).toBe(stored?.name);
    expect(updated?.logo).toBe(logo);
  });
});
