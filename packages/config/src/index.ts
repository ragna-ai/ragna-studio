import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { config as dotenvConfig } from 'dotenv';
import {
  ConfigService,
  EMBEDDING_PROFILE_IDS,
  KNOWLEDGE_ENGINE_IDS,
} from './services/config.service';

/** pnpm may place this package elsewhere, but dev scripts always run with cwd inside the repo. */
export function findRepoRoot(startDir: string): string {
  let dir = startDir;
  while (!existsSync(resolve(dir, 'pnpm-workspace.yaml'))) {
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error('Could not locate monorepo root (no pnpm-workspace.yaml found)');
    }
    dir = parent;
  }
  return dir;
}

// In production the container runtime injects env vars.
if (process.env.NODE_ENV !== 'production') {
  const rootDir = findRepoRoot(process.cwd());

  // dotenv never overwrites, so .env.testing wins over .env in tests.
  const envFiles = process.env.NODE_ENV === 'test' ? ['.env.testing', '.env'] : ['.env'];

  dotenvConfig({ path: envFiles.map((file) => resolve(rootDir, file)), quiet: true });
}

export { ConfigService, EMBEDDING_PROFILE_IDS, KNOWLEDGE_ENGINE_IDS };
export const config = new ConfigService();
