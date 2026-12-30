// Bun as PID 1 ignores SIGTERM without a handler, and the Nitro preset registers none.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => process.exit(0));
}

await import('./server/index.mjs');
