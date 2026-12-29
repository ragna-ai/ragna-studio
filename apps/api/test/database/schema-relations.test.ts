import * as schema from '@repo/database/schema';
import { expect, test } from 'bun:test';

const IS_DRIZZLE_TABLE = Symbol.for('drizzle:IsDrizzleTable');

function isDrizzleTable(value: unknown): boolean {
  return typeof value === 'object' && value !== null && IS_DRIZZLE_TABLE in value;
}

test('every exported table is registered in the relations', () => {
  const registeredTables = new Set<unknown>(
    Object.values(schema.relations).map((relation) => relation.table),
  );
  const exportedTables = Object.entries(schema).filter(([, value]) => isDrizzleTable(value));
  const missingTables = exportedTables
    .filter(([, table]) => !registeredTables.has(table))
    .map(([name]) => name);

  expect(exportedTables.length).toBeGreaterThan(0);
  expect(missingTables).toEqual([]);
});
