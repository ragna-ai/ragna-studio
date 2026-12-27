import { db } from '@repo/database';
import { seedAuthenticatedUser, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';

const sessionUserSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  image: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  role: z.string().nullable(),
  banned: z.boolean().nullable(),
  banReason: z.string().nullable(),
  banExpires: z.string().nullable(),
  locale: z.string().nullable(),
});

const userProfileResponseSchema = z.strictObject({ user: sessionUserSchema });

const updatedUserProfileResponseSchema = z.strictObject({
  user: sessionUserSchema.extend({ deletedAt: z.string().nullable() }),
});

function patchProfile(cookieHeader: string, body: object) {
  return app.request('/user/profile', {
    method: 'PATCH',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('GET /user/profile', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('returns the authenticated user for a valid session cookie', async () => {
    const { userId, cookieHeader } = await seedAuthenticatedUser();

    const response = await app.request('/user/profile', {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);

    const body = userProfileResponseSchema.parse(await response.json());
    expect(body.user.id).toBe(userId);
  });

  test('rejects the request when no session cookie is sent', async () => {
    const response = await app.request('/user/profile');

    expect(response.status).toBe(StatusCodes.UNAUTHORIZED);
  });
});

describe('PATCH /user/profile language', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('stores the chosen language and returns it on the next read', async () => {
    const { cookieHeader } = await seedAuthenticatedUser();

    const response = await patchProfile(cookieHeader, { locale: 'en' });

    expect(response.status).toBe(StatusCodes.OK);
    expect(updatedUserProfileResponseSchema.parse(await response.json()).user.locale).toBe('en');
    const read = await app.request('/user/profile', { headers: { cookie: cookieHeader } });
    expect(userProfileResponseSchema.parse(await read.json()).user.locale).toBe('en');
  });

  test.each([['xx'], [null]])('rejects the language %p and keeps the stored one', async (value) => {
    const { userId, cookieHeader } = await seedAuthenticatedUser();
    await patchProfile(cookieHeader, { locale: 'de' });

    const response = await patchProfile(cookieHeader, { locale: value });

    expect(response.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
    const row = await db.query.user.findFirst({ where: { id: userId } });
    expect(row?.locale).toBe('de');
  });
});

async function nameOf(userId: string): Promise<string | undefined> {
  const row = await db.query.user.findFirst({ where: { id: userId } });
  return row?.name;
}

describe('PATCH /user/profile name', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test.each([
    ['of 1 character', 'a'],
    ['of 100 characters', 'a'.repeat(100)],
  ])('stores a name %s', async (_label, name) => {
    const { userId, cookieHeader } = await seedAuthenticatedUser();

    const response = await patchProfile(cookieHeader, { name });

    expect(response.status).toBe(StatusCodes.OK);
    expect(await nameOf(userId)).toBe(name);
  });

  test('stores the name trimmed', async () => {
    const { userId, cookieHeader } = await seedAuthenticatedUser();

    const response = await patchProfile(cookieHeader, { name: '  Ada Lovelace  ' });

    expect(response.status).toBe(StatusCodes.OK);
    expect(await nameOf(userId)).toBe('Ada Lovelace');
  });

  test.each([
    ['a blank name', '   '],
    ['a name of 101 characters', 'a'.repeat(101)],
  ])('rejects %s and keeps the stored one', async (_label, name) => {
    const { userId, cookieHeader } = await seedAuthenticatedUser();
    const storedName = await nameOf(userId);

    const response = await patchProfile(cookieHeader, { name });

    expect(response.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
    expect(await nameOf(userId)).toBe(storedName);
  });
});

describe('POST /auth/update-user', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('is disabled, so the name only changes through the profile', async () => {
    const { userId, cookieHeader } = await seedAuthenticatedUser();
    const storedName = await nameOf(userId);

    const response = await app.request('/auth/update-user', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Another name' }),
    });

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
    expect(await nameOf(userId)).toBe(storedName);
  });
});
