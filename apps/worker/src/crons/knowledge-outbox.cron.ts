import { reconcileKnowledgeBases, relayKnowledgeOutbox } from '@repo/knowledge';
import { logger } from '@repo/logger';

/** Safety net behind the API's relay right after commit: sends entries that relay missed. */
export async function knowledgeOutboxRelayProcessor() {
  const relayedCount = await relayKnowledgeOutbox();
  if (relayedCount > 0) {
    logger.debug(`Knowledge outbox relay sent ${relayedCount} entry(ies)`);
  }
}

/** Nightly: re-ingests ready files an engine lost and removes index entries without a file. */
export async function knowledgeReconcileProcessor() {
  const { reingestedFileCount, removedFileCount } = await reconcileKnowledgeBases();
  if (reingestedFileCount > 0 || removedFileCount > 0) {
    logger.info(
      `Knowledge reconcile re-ingested ${reingestedFileCount} and removed ${removedFileCount} file(s)`,
    );
  }
}
