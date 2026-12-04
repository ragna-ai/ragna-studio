import { logger } from '@repo/logger';
import { relayOutbox } from '@repo/queue';

/** Safety net behind the relay right after commit: sends rows that relay missed. */
export async function outboxRelayProcessor() {
  const { sentCount, failedCount } = await relayOutbox();
  if (sentCount > 0 || failedCount > 0) {
    logger.debug(`Outbox relay sent ${sentCount} job(s), ${failedCount} failed`);
  }
}
