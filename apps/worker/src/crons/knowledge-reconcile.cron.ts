import { reconcileKnowledgeBases } from '@repo/knowledge';
import { logger } from '@repo/logger';

export async function knowledgeReconcileProcessor() {
  const { reingestedFileCount, removedFileCount } = await reconcileKnowledgeBases();
  if (reingestedFileCount > 0 || removedFileCount > 0) {
    logger.info(
      `Knowledge reconcile re-ingested ${reingestedFileCount} and removed ${removedFileCount} file(s)`,
    );
  }
}
