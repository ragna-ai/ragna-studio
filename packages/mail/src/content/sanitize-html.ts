// Deliberate copy of apps/web's `sanitizeHtmlForIframe` (this package can't depend on it): change both together.

import DOMPurify from 'isomorphic-dompurify';

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName !== 'A' || !node.hasAttribute('href')) {
    return;
  }
  node.setAttribute('target', '_blank');
  // Blocks window.opener access.
  node.setAttribute('rel', 'noopener noreferrer');
});

export function sanitizeQuotedHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    SANITIZE_DOM: true,
    SANITIZE_NAMED_PROPS: true,
    // So relative links resolve in the iframe.
    ADD_TAGS: ['base'],
    ADD_ATTR: ['target', 'rel'],
    // "style" is allowed on purpose: email HTML needs it.
    FORBID_TAGS: [
      'script',
      'iframe',
      'object',
      'embed',
      'form',
      'input',
      'button',
      'select',
      'textarea',
      'base',
      'meta',
      'link', // Prevents external stylesheets and resource preloads.
      'audio',
      'video',
      'source',
      'track',
    ],
    FORBID_ATTR: ['onclick', 'onerror', 'onload', 'onmouseover'],
  });
}
