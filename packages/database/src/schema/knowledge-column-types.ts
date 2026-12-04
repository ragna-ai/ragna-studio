import { customType } from 'drizzle-orm/pg-core';

/** pgvector `vector` without fixed dimensions, so index versions with different dimensions can share a table. */
export const unsizedVector = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return 'vector';
  },
  toDriver(value) {
    return JSON.stringify(value);
  },
  fromDriver(value) {
    return value.slice(1, -1).split(',').map(Number);
  },
});

/** Full-text search vector. Only used as a generated column, so it is read-only. */
export const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});
