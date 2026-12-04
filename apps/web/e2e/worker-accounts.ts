import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';

const API_DIR = resolve(import.meta.dirname, '../../api');
const AUTH_DIR = resolve(import.meta.dirname, '.auth');
const WEB_ORIGIN = 'http://localhost:3100';

const seedResultSchema = z.object({
  cookieHeader: z.string(),
  workspaceId: z.string(),
  memberCookieHeader: z.string(),
  memberWorkspaceId: z.string(),
});

const storageStateSchema = z.object({
  origins: z.array(
    z.object({
      localStorage: z.array(z.object({ name: z.string(), value: z.string() })),
    }),
  ),
});

export interface WorkerStorageStatePaths {
  owner: string;
  member: string;
}

/** Playwright sets this in every worker process; the same index is reused after a worker restart. */
function currentParallelIndex(): number {
  return Number(process.env.TEST_PARALLEL_INDEX ?? 0);
}

export function storageStatePathsFor(
  parallelIndex: number,
): WorkerStorageStatePaths {
  return {
    owner: resolve(AUTH_DIR, `owner-${parallelIndex}.json`),
    member: resolve(AUTH_DIR, `member-${parallelIndex}.json`),
  };
}

/** Runs the Bun seed script. `reset` truncates the database; otherwise it seeds one owner and one member. */
function runSeedScript(mode: 'reset' | 'accounts'): string {
  return execFileSync('bun', ['test/e2e/seed-user.ts', mode], {
    cwd: API_DIR,
    env: { ...process.env, NODE_ENV: 'test' },
    encoding: 'utf8',
  });
}

/** Empties the test database and seeds the data every worker shares (the language model). */
export function resetDatabase(): void {
  runSeedScript('reset');
}

/** Writes a Playwright storage state holding the session cookie and the active workspace. */
function writeStorageState(
  path: string,
  cookieHeader: string,
  workspaceId: string,
): void {
  const separatorIndex = cookieHeader.indexOf('=');
  const name = cookieHeader.slice(0, separatorIndex);
  const value = cookieHeader.slice(separatorIndex + 1);

  const storageState = {
    cookies: [
      {
        name,
        value,
        domain: 'localhost',
        path: '/',
        expires: -1,
        httpOnly: true,
        secure: false,
        sameSite: 'Lax',
      },
      {
        name: 'i18n_redirected',
        value: 'en',
        domain: 'localhost',
        path: '/',
        expires: -1,
        httpOnly: false,
        secure: false,
        sameSite: 'Lax',
      },
    ],
    origins: [
      {
        origin: WEB_ORIGIN,
        localStorage: [{ name: 'workspace-scope', value: workspaceId }],
      },
    ],
  };

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(storageState));
}

/** Seeds a fresh owner and member for one worker and writes their storage states. */
export function seedWorkerAccounts(
  parallelIndex: number,
): WorkerStorageStatePaths {
  const seed = seedResultSchema.parse(JSON.parse(runSeedScript('accounts')));
  const paths = storageStatePathsFor(parallelIndex);
  writeStorageState(paths.owner, seed.cookieHeader, seed.workspaceId);
  writeStorageState(
    paths.member,
    seed.memberCookieHeader,
    seed.memberWorkspaceId,
  );
  return paths;
}

/** Id of the shared workspace of this worker's owner. */
export function readWorkspaceId(): string {
  const state = storageStateSchema.parse(
    JSON.parse(
      readFileSync(storageStatePathsFor(currentParallelIndex()).owner, 'utf8'),
    ),
  );
  const entry = state.origins
    .flatMap((origin) => origin.localStorage)
    .find((item) => item.name === 'workspace-scope');
  if (!entry) {
    throw new Error('workspace-scope missing in storage state');
  }
  return entry.value;
}
