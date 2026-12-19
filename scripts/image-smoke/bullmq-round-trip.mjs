// Shared by the image smoke scripts. Mounted next to them in /app, so
// `@repo/queue` resolves from the image exactly as the app resolves it.
import { createRequire } from 'node:module';

export async function checkBullmqRoundTrip() {
  const queueRequire = createRequire(
    createRequire(import.meta.url).resolve('@repo/queue/package.json'),
  );
  const { Queue, Worker } = queueRequire('bullmq');
  const connection = { host: process.env.REDIS_HOST, port: Number(process.env.REDIS_PORT) };
  const name = `image-smoke-${Date.now()}`;
  const queue = new Queue(name, { connection });
  const worker = new Worker(name, async (job) => job.data.value * 2, { connection });
  try {
    const job = await queue.add('double', { value: 21 });
    for (let attempt = 0; attempt < 50 && !(await job.isCompleted()); attempt++)
      await Bun.sleep(200);
    const finished = await queue.getJob(job.id);
    if (finished?.returnvalue !== 42)
      throw new Error(`bullmq: unexpected result ${finished?.returnvalue}`);
    console.log('bullmq round trip ok');
  } finally {
    await worker.close();
    await queue.obliterate({ force: true });
    await queue.close();
  }
}
