import { expect, test as base } from '@playwright/test';
import { seedWorkerAccounts } from './worker-accounts';
import type { WorkerStorageStatePaths } from './worker-accounts';

interface WorkerFixtures {
  workerAccounts: WorkerStorageStatePaths;
}

/**
 * `test` for every spec. Each worker seeds its own owner, member and workspace
 * once, so workers never see each other's data. Pages and `request` run as
 * the worker's owner.
 */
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
