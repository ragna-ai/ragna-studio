import { customType } from 'drizzle-orm/pg-core';

/** No fixed dimensions, so index versions can share a table. */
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

/** Generated column only, so read-only. */
export const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});
