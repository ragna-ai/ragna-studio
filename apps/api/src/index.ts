import { checkEnvConfiguredAiFeatures } from '@repo/ai-core';
import { config } from '@repo/config';
import { checkAppKeysAtStartup, getOAuthCallbackUrl } from '@repo/integrations';
import { logger } from '@repo/logger';
import { setTimeout } from 'node:timers/promises';
import { app } from './app';
import { MAX_REQUEST_BODY_BYTES } from './middlewares/bodyLimit';
import { websocket } from './ws/socket';

function main() {
  logger.info('Starting API server...');
  checkAppKeysAtStartup();
  checkEnvConfiguredAiFeatures(['chat-titles']);

  const port = config.apiPort;
  // Bun's default 10s idle timeout would cut off streaming responses.
  const server = Bun.serve({
    port,
    fetch: app.fetch,
    idleTimeout: 0,
    maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
    websocket: {
      ...websocket,
      // The tab that sent a `message` must also receive its frames (multi-tab sync).
      publishToSelf: true,
    },
  });

  logger.info(`API server listening on http://localhost:${port}`);
  logger.info(`Integration OAuth redirect URI for provider apps: ${getOAuthCallbackUrl()}`);

  return server;
}

async function gracefulShutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down gracefully...`);
  if (server) {
    // server.stop() can hang on open connections, and a later stop(true) doesn't resolve it, so race a timeout.
    await Promise.race([server.stop(), setTimeout(2000)]);
    await server.stop(true);
  }
  process.exit(0);
}

let server: ReturnType<typeof main>;

try {
  server = main();
} catch (error) {
  logger.error('API server startup failed:', error);
  process.exit(1);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection:', reason);
  process.exit(1);
});
