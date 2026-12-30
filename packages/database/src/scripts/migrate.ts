// drizzle's migrate() has no locking (drizzle-orm#874), so an advisory lock on one client guards concurrent deploys.
import { Client } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { config } from '@repo/config';

const MIGRATION_LOCK_KEY = 8_902_113;

async function main(): Promise<void> {
  const client = new Client({
    connectionString: config.getSecret('DATABASE_URL'),
    ssl: config.dbSSL ? { rejectUnauthorized: false } : false,
  });
  await client.connect();

  try {
    console.log('Waiting for migration lock...');
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);

    console.log('Running migrations...');
    await migrate(drizzle({ client }), { migrationsFolder: './drizzle' });
    console.log('Migrations complete.');
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    await client.end();
  }
}

main().catch((error) => {
  console.error('Migration failed:', error);
  process.exit(1);
});
