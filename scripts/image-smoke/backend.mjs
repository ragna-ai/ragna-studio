// Smoke test for the backend image. Mounted into /app and run with `bun`.
// Usage: bun image-smoke.mjs   (needs REDIS_HOST / REDIS_PORT)
import { checkBullmqRoundTrip } from './bullmq-round-trip.mjs';

await checkBullmqRoundTrip();
