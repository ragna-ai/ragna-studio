import { db, sql } from '@repo/database';

// Keep in sync with DB_DATABASE in .env.testing.
const TEST_DATABASE_NAME = 'studio_test';

export interface ConnectedDatabaseName {
  name: string;
}

export async function getConnectedDatabaseName(): Promise<ConnectedDatabaseName> {
  const result = await db.execute<{ name: string }>(sql`select current_database() as name`);
  const [row] = result.rows;

  if (!row) {
    throw new Error('Could not determine the connected database name.');
  }

  return { name: row.name };
}

/** Guards against truncating or seeding the dev database. */
export async function assertConnectedToTestDatabase(): Promise<void> {
  const { name } = await getConnectedDatabaseName();

  if (name !== TEST_DATABASE_NAME) {
    throw new Error(
      `Refusing to continue: expected the "${TEST_DATABASE_NAME}" database but connected to "${name}". ` +
        'Check that NODE_ENV=test is set before any other import (Bun sets this automatically for `bun test`).',
    );
  }
}
