const NON_VISIBLE_SELECTOR = 'script, style, template';

/** Office adds a picture of copied text as a file. */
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
