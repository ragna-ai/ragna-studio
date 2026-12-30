import DOMPurify from 'isomorphic-dompurify';

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName !== 'A' || !node.hasAttribute('href')) {
    return;
  }
  node.setAttribute('target', '_blank');
  node.setAttribute('rel', 'noopener noreferrer');
});

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html);
}

export interface SanitizedIframeHtml {
  headHtml: string;
  bodyHtml: string;
}

export function sanitizeHtmlForIframe(html: string): SanitizedIframeHtml {
  const clean = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    // Without it DOMPurify drops <head>, and with it newsletter <style> blocks.
    WHOLE_DOCUMENT: true,
    // Protects against hostile id/name values in untrusted markup.
    SANITIZE_DOM: true,
    SANITIZE_NAMED_PROPS: true,
    // So relative links in the iframe resolve.
    ADD_TAGS: ['base'],
    ADD_ATTR: ['target', 'rel'],
    // "style" is deliberately allowed: email HTML needs it.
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

  const doc = new DOMParser().parseFromString(clean, 'text/html');
  return {
    headHtml: doc.head.innerHTML,
    bodyHtml: doc.body.innerHTML,
  };
}
