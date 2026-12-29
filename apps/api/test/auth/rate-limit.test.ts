import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { runInOwnProcess } from '../agent/support/run-in-own-process';

const SIGN_IN_SCRIPT = resolve(import.meta.dir, 'support/sign-in-run.ts');

// An unknown provider: the request is counted and then ends without a database or a vendor.
const COUNTED = StatusCodes.NOT_FOUND;
const LIMITED = StatusCodes.TOO_MANY_REQUESTS;

const FIRST_IP = '203.0.113.1';
const SECOND_IP = '203.0.113.2';

const resultSchema = z.strictObject({ statuses: z.array(z.number()) });

/** Sends one sign-in request per header set, all to the same process, and returns the statuses. */
async function signIn(
  requestHeaders: Record<string, string>[],
  env: Record<string, string> = {},
): Promise<number[]> {
  const result = await runInOwnProcess(SIGN_IN_SCRIPT, [JSON.stringify(requestHeaders)], {
    BETTER_AUTH_SECRET: 'a-secret-that-only-this-test-process-uses',
    // Pinned: outside production the root .env is loaded for every variable that isn't set.
    TRUSTED_CLIENT_IP_HEADER: '',
    LOG_LEVEL: 'error',
    ...env,
  });
  return resultSchema.parse(result).statuses;
}

/** Sign-in paths allow three requests per window, so the fourth one of a client is limited. */
function fourTimes(headers: Record<string, string>): Record<string, string>[] {
  return [headers, headers, headers, headers];
}

const CLIENT_IP_HEADERS = [
  { setting: '', header: 'x-forwarded-for' },
  { setting: 'cf-connecting-ip', header: 'cf-connecting-ip' },
];

describe('the rate limit of sign-in requests', () => {
  test.each(CLIENT_IP_HEADERS)(
    'counts each client IP of the $header header on its own with the setting "$setting"',
    async ({ setting, header }) => {
      const statuses = await signIn(
        [...fourTimes({ [header]: FIRST_IP }), { [header]: SECOND_IP }],
        { TRUSTED_CLIENT_IP_HEADER: setting },
      );

      expect(statuses).toEqual([COUNTED, COUNTED, COUNTED, LIMITED, COUNTED]);
    },
  );

  test('reads only the configured header', async () => {
    const statuses = await signIn(
      ['198.51.100.1', '198.51.100.2', '198.51.100.3', '198.51.100.4'].map((otherIp) => ({
        'x-forwarded-for': FIRST_IP,
        'cf-connecting-ip': otherIp,
      })),
    );

    expect(statuses).toEqual([COUNTED, COUNTED, COUNTED, LIMITED]);
  });

  test('is also on in development', async () => {
    const statuses = await signIn(fourTimes({ 'x-forwarded-for': FIRST_IP }), {
      NODE_ENV: 'development',
    });

    expect(statuses).toEqual([COUNTED, COUNTED, COUNTED, LIMITED]);
  });
});
