import { config } from '@repo/config';
import { spyOn, type Mock } from 'bun:test';

/** Other secrets keep their values. */
export function removeProviderKey(envVar: string): Mock<typeof config.getSecret> {
  return spyOn(config, 'getSecret').mockImplementation((key) =>
    key === envVar ? '' : (process.env[key] ?? ''),
  );
}
