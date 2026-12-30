import { expect, test as base } from '@playwright/test';
import {
  seedWorkerAccounts,
  type WorkerStorageStatePaths,
} from './worker-accounts';

interface WorkerFixtures {
  workerAccounts: WorkerStorageStatePaths;
}

/** Each worker seeds its own data, so workers never see each other's. */
export const test = base.extend<object, WorkerFixtures>({
  workerAccounts: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright requires a destructured first argument
    async ({}, use, workerInfo) => {
      await use(seedWorkerAccounts(workerInfo.parallelIndex));
    },
    { scope: 'worker', auto: true },
  ],
  storageState: async ({ workerAccounts }, use) => {
    await use(workerAccounts.owner);
  },
});

export { expect };
