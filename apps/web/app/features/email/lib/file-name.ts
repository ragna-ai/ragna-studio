const MAX_EXTENSION_LENGTH = 10;

export interface SplitFileName {
  stem: string;
  /** With its dot; empty when there is none worth keeping visible. */
  extension: string;
}

export function splitFileName(name: string): SplitFileName {
  const dotIndex = name.lastIndexOf('.');
  const extensionLength = name.length - dotIndex - 1;
  const hasExtension =
    dotIndex > 0 &&
    extensionLength > 0 &&
    extensionLength <= MAX_EXTENSION_LENGTH;
  if (!hasExtension) return { stem: name, extension: '' };
  return { stem: name.slice(0, dotIndex), extension: name.slice(dotIndex) };
}

export function fileIconName(mimeType: string): string {
  return mimeType.startsWith('image/')
    ? 'hugeicons:image-01'
    : 'hugeicons:file-02';
}
