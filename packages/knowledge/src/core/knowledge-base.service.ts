/** Longest extracted text kept for one file. The rest is cut off and the file is flagged. */
export const MAX_KNOWLEDGE_FILE_CHARS = 500_000;

/** Most extracted text the ready files of one knowledge base may hold together. */
export const MAX_KNOWLEDGE_BASE_CHARS = 5_000_000;

export const MAX_FILES_PER_KNOWLEDGE_BASE = 25;

export function hasRoomForKnowledgeFiles({
  existingFileCount,
  newFileCount,
}: {
  existingFileCount: number;
  newFileCount: number;
}): boolean {
  return existingFileCount + newFileCount <= MAX_FILES_PER_KNOWLEDGE_BASE;
}
