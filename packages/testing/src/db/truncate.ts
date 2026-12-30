import { db, sql } from '@repo/database';
import { assertConnectedToTestDatabase } from './db-guard';

export interface TruncateAllTablesResult {
  truncatedTables: string[];
}

/** `jwks` is kept: the JWKS cached by `requireMcpAuth` can't follow a rotated key. */
export async function truncateAllTables(): Promise<TruncateAllTablesResult> {
  await assertConnectedToTestDatabase();

  const result = await db.execute<{ tablename: string }>(sql`
    select tablename from pg_tables
    where schemaname = 'public' and tablename not like '%drizzle%' and tablename <> 'jwks'
  `);
  const truncatedTables = result.rows.map((row) => row.tablename);

  if (truncatedTables.length === 0) {
    return { truncatedTables };
  }

  const tableIdentifiers = sql.join(
    truncatedTables.map((tableName) => sql.identifier(tableName)),
    sql`, `,
  );

  await db.execute(sql`truncate table ${tableIdentifiers} restart identity cascade`);

  return { truncatedTables };
}
