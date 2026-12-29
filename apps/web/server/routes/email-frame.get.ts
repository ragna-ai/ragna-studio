const BLOCKED_IMAGE_SOURCES = 'data:';
const ALLOWED_IMAGE_SOURCES = 'https: data:';

function emailFramePolicy(areImagesAllowed: boolean): string {
  const directives = [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `img-src ${areImagesAllowed ? ALLOWED_IMAGE_SOURCES : BLOCKED_IMAGE_SOURCES}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ];
  if (areImagesAllowed) {
    directives.push('upgrade-insecure-requests');
  }
  return directives.join('; ');
}

/** The empty page a received email is written into, with its own policy in place of the app's. */
export default defineEventHandler((event) => {
  const areImagesAllowed = getQuery(event).images === 'allowed';

  setResponseHeaders(event, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': emailFramePolicy(areImagesAllowed),
    // The sender's image host must not learn where the app runs.
    'referrer-policy': 'no-referrer',
  });
  return '<!doctype html><html><head></head><body></body></html>';
});
