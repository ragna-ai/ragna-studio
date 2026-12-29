import { ConfigService } from '@repo/config';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';

const ENV_KEY = 'TRUSTED_CLIENT_IP_HEADER';

describe('TRUSTED_CLIENT_IP_HEADER', () => {
  const originalValue = process.env[ENV_KEY];
  const errorLog = spyOn(console, 'error').mockImplementation(() => {});

  function configuredHeader(value: string | undefined): string {
    if (value === undefined) delete process.env[ENV_KEY];
    else process.env[ENV_KEY] = value;
    return new ConfigService().trustedClientIpHeader;
  }

  afterEach(() => {
    if (originalValue === undefined) delete process.env[ENV_KEY];
    else process.env[ENV_KEY] = originalValue;
    errorLog.mockClear();
  });

  test.each([undefined, '', '   '])('is x-forwarded-for for the value %p', (value) => {
    expect(configuredHeader(value)).toBe('x-forwarded-for');
  });

  test('is trimmed and lower-cased', () => {
    expect(configuredHeader('  CF-Connecting-IP ')).toBe('cf-connecting-ip');
  });

  test.each(['x-forwarded-for, cf-connecting-ip', 'x forwarded for', 'x-forwarded-for:'])(
    'fails at startup for the value %p',
    (value) => {
      expect(() => configuredHeader(value)).toThrow('Environment validation failed');
      expect(errorLog.mock.calls.flat().join('\n')).toContain(
        `${ENV_KEY} must be a single HTTP header name`,
      );
    },
  );
});
