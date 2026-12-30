const UNLABELED_SEGMENT = 'unlabeled';

export function toUnlabeledPrefix(prefix: string): string {
  return `${prefix}/${UNLABELED_SEGMENT}`;
}

export function toLabeledStorageKey(rawKey: string): string {
  const segment = `/${UNLABELED_SEGMENT}/`;
  if (!rawKey.includes(segment)) {
    throw new Error(`Storage key is not an unlabeled key: ${rawKey}`);
  }

  return rawKey.replace(segment, '/');
}
