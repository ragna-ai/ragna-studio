import { config } from '@repo/config';
import { spyOn } from 'bun:test';
import type { Mock } from 'bun:test';

/** Leaves one provider without its key. Every other secret keeps its value. */
export function removeProviderKey(envVar: string): Mock<typeof config.getSecret> {
  return spyOn(config, 'getSecret').mockImplementation((key) =>
    key === envVar ? '' : (process.env[key] ?? ''),
  );
}
