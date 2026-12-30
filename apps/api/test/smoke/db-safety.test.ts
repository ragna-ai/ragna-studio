import { getConnectedDatabaseName } from '@repo/testing';
import { describe, expect, test } from 'bun:test';

// Other tests truncate tables, so a wrong database would wipe dev data.
describe('test database safety', () => {
  test('the API connects to the dedicated test database, never the dev one', async () => {
    const { name } = await getConnectedDatabaseName();

    expect(name).toBe('studio_test');
  });
});
