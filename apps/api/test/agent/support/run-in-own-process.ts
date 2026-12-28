import { expect } from 'bun:test';

/** The env is complete and in production mode, so no `.env` value of the machine gets in. */
export async function runInOwnProcess(
  script: string,
  args: string[],
  env: Record<string, string>,
): Promise<unknown> {
  const child = Bun.spawn([process.execPath, '--no-env-file', script, ...args], {
    cwd: import.meta.dir,
    env: { NODE_ENV: 'production', ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  expect(exitCode, stderr).toBe(0);
  return JSON.parse(stdout.trim().split('\n').at(-1) ?? '');
}
