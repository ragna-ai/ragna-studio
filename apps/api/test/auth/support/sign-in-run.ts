// Runs in its own process: the rate limit is off in the test process, and better-auth reads NODE_ENV once.
import { app } from '../../../src/app';

const requestHeaders: Record<string, string>[] = JSON.parse(process.argv[2] ?? '[]');

const statuses: number[] = [];
for (const headers of requestHeaders) {
  const response = await app.request('/auth/sign-in/social', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ provider: 'unknown' }),
  });
  statuses.push(response.status);
}
console.log(JSON.stringify({ statuses }));
process.exit(0);
