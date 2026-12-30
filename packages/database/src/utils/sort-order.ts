import { sql, type AnyColumn, type SQL } from 'drizzle-orm';

// Sort keys compare byte-wise, but locale collation orders letters differently, so force `COLLATE "C"`.

export function byteOrderAsc(column: AnyColumn): SQL {
  return sql`${column} COLLATE "C" ASC`;
}

export function byteOrderDesc(column: AnyColumn): SQL {
  return sql`${column} COLLATE "C" DESC`;
}
