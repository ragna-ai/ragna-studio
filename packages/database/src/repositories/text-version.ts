/** The stored text that rejected an outdated save. */
export interface TextConflict {
  field: 'content' | 'title' | 'description';
  text: string;
  version: number;
  /** False when the stored text can no longer be edited. */
  isReplaceable: boolean;
}

export interface TextSave {
  storedText: string;
  storedVersion: number;
  /** Undefined when the save leaves this text alone. */
  sentText: string | undefined;
  /** Undefined when the caller overwrites whatever is stored. */
  expectedVersion: number | undefined;
}

/** Already stored text is no conflict: an earlier save's response got lost. */
export function isOutdatedSave({
  storedText,
  storedVersion,
  sentText,
  expectedVersion,
}: TextSave): boolean {
  if (sentText === undefined || expectedVersion === undefined) return false;
  return expectedVersion !== storedVersion && sentText !== storedText;
}

export function nextTextVersion({
  storedText,
  storedVersion,
  sentText,
}: Omit<TextSave, 'expectedVersion'>): number {
  const isChanged = sentText !== undefined && sentText !== storedText;
  return isChanged ? storedVersion + 1 : storedVersion;
}
