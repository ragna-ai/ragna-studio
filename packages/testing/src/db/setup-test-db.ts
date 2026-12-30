import { config } from '@repo/config';
import { $, SQL } from 'bun';

const TEST_DATABASE_NAME = 'studio_test';

export async function setupTestDatabase(): Promise<void> {
  const testDatabaseUrl = new URL(config.getSecret('DATABASE_URL'));
  const testDatabaseName = testDatabaseUrl.pathname.replace(/^\//, '');

  // A DATABASE_URL in .env wins over DB_DATABASE, so the --force push could hit the dev database.
  if (testDatabaseName !== TEST_DATABASE_NAME) {
    throw new Error(
      `Refusing to run against "${testDatabaseName}", expected ${TEST_DATABASE_NAME}.`,
    );
  }

  await recreateDatabase(testDatabaseUrl, testDatabaseName);
  await ensureExtensions(testDatabaseUrl);
  await pushSchema(testDatabaseName);

  console.log('Test database ready.');
}

async function recreateDatabase(testDatabaseUrl: URL, testDatabaseName: string): Promise<void> {
  // You can't drop or create the database you're connected to.
  const adminDatabaseUrl = new URL(testDatabaseUrl);
  adminDatabaseUrl.pathname = '/postgres';

  const adminDb = new SQL(adminDatabaseUrl.toString());
  try {
    console.log(`Recreating database "${testDatabaseName}"...`);
    await adminDb.unsafe(`drop database if exists ${testDatabaseName} with (force)`);
    await adminDb.unsafe(`create database ${testDatabaseName}`);
  } finally {
    await adminDb.close();
  }
}

async function ensureExtensions(testDatabaseUrl: URL): Promise<void> {
  // docker/postgres-init.sql only creates these for the default database.
  const testDb = new SQL(testDatabaseUrl.toString());
  try {
    await testDb.unsafe('create extension if not exists vector');
    await testDb.unsafe('create extension if not exists pg_trgm');
  } finally {
    await testDb.close();
  }
}

async function pushSchema(testDatabaseName: string): Promise<void> {
  console.log(`Pushing drizzle schema into "${testDatabaseName}"...`);
  // --force is safe only because of the studio_test assertion above.
  await $`pnpm --filter @repo/database exec drizzle-kit push --force`;
}
