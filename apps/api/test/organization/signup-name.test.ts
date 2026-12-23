import { config } from '@repo/config';
import { db } from '@repo/database';
import { resetProviderMocks, setProviderProfile, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import * as z from 'zod';
import { app } from '../../src/app';

const authUrlSchema = z.strictObject({ url: z.string(), redirect: z.boolean() });

const EMAIL = 'anna@example.com';

async function signUpWithGoogle(name: string) {
  setProviderProfile('google', { id: 'google-sub-1', email: EMAIL, name });
  const start = await app.request('/auth/sign-in/social', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: config.appUrl },
    body: JSON.stringify({ provider: 'google', callbackURL: `${config.appUrl}/` }),
  });
  const authorizeUrl = new URL(authUrlSchema.parse(await start.json()).url);
  const stateCookies = start.headers.getSetCookie().map((cookie) => cookie.split(';')[0] ?? '');

  await app.request(
    `/auth/callback/google?code=sign-in-code&state=${authorizeUrl.searchParams.get('state')}`,
    { headers: { cookie: stateCookies.join('; ') }, redirect: 'manual' },
  );
}

async function storedNames() {
  const user = await db.query.user.findFirst({ where: { email: EMAIL } });
  const organization = await db.query.organization.findFirst();
  return { user: user?.name, organization: organization?.name };
}

beforeEach(async () => {
  await truncateAllTables();
  resetProviderMocks();
});

describe('sign-up with a long provider name', () => {
  test('shortens the user and organization name to 100 characters', async () => {
    await signUpWithGoogle('a'.repeat(140));

    const shortened = 'a'.repeat(100);
    expect(await storedNames()).toEqual({ user: shortened, organization: shortened });
  });

  test('keeps a two-unit character whole at the cut', async () => {
    await signUpWithGoogle(`${'a'.repeat(99)}\u{1F600}tail`);

    const shortened = 'a'.repeat(99);
    expect(await storedNames()).toEqual({ user: shortened, organization: shortened });
  });
});
