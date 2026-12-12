const NON_VISIBLE_SELECTOR = 'script, style, template';

/** Drops the files of a text paste: Office adds a picture of the copied text as a file. */
export function filesToAttachFromPaste(files: File[], html: string): File[] {
  return hasVisibleText(html) ? [] : files;
}

function hasVisibleText(html: string): boolean {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  body
    .querySelectorAll(NON_VISIBLE_SELECTOR)
    .forEach((element) => element.remove());
  return (body.textContent ?? '').trim() !== '';
}
