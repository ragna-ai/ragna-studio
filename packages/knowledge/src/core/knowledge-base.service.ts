/** Longer text is cut off and the file flagged. */
export const MAX_KNOWLEDGE_FILE_CHARS = 500_000;

/** Combined limit for the ready files of one knowledge base. */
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
