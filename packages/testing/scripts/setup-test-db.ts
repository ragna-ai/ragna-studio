#!/usr/bin/env bun
// test:setup sets NODE_ENV=test, which a plain script run lacks, so .env.testing loads.
import { setupTestDatabase } from '../src/db/setup-test-db';

await setupTestDatabase();
