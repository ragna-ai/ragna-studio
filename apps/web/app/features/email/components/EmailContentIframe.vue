<script setup lang="ts">
const FRAME_PATH = '/email-frame';

const props = defineProps<{
  html: string;
  areImagesAllowed: boolean;
}>();

const emit = defineEmits<{
  imagesBlocked: [];
}>();

const iframe = ref<HTMLIFrameElement | null>(null);
const iframeHeight = ref(0);

let resizeObserver: ResizeObserver | undefined;
// Only set once the frame page has loaded, so the email is never written into a page without its policy.
let frameDocument: Document | undefined;

const frameSrc = computed(() =>
  props.areImagesAllowed ? `${FRAME_PATH}?images=allowed` : FRAME_PATH,
);

// Senders style dark mode via `@media (prefers-color-scheme: dark)`, which the browser
// matches against the OS/browser theme. We always want light, so disarm it here.
function forceLightMode(html: string): string {
  return html.replace(
    /prefers-color-scheme\s*:\s*dark/gi,
    'prefers-color-scheme: light',
  );
}

const emailDocument = computed(() => {
  const { headHtml, bodyHtml } = sanitizeHtmlForIframe(props.html);

  return {
    head: `
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="color-scheme" content="light">
        <!-- Defensive layout CSS; email-provided CSS can still override this. -->
        <style>
          html,
          body {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            max-width: 100%;
            overflow: hidden;
            overflow-wrap: break-word;
            color-scheme: light;
          }
          body {
            font-family:
              Inter,
              ui-sans-serif,
              system-ui,
              -apple-system,
              BlinkMacSystemFont,
              "Segoe UI",
              Roboto,
              Arial,
              sans-serif;
            font-size: 14px;
            line-height: 20px;
            color: oklch(0.216 0.006 56.043);
          }            
          body > :first-child {
            margin-top: 0;
          }
          body > :last-child {
            margin-bottom: 0;
          }
          *,
          *::before,
          *::after {
            box-sizing: border-box;
          }
        </style>
        <!-- Sender-provided head content (e.g. newsletter <style> rules); can override the defensive CSS above. -->
        ${forceLightMode(headHtml)}
    `,
    body: forceLightMode(bodyHtml),
  };
});

/** Writing into the loaded page keeps the policy that came with it. */
function writeEmail(doc: Document) {
  doc.head.innerHTML = emailDocument.value.head;
  doc.body.innerHTML = emailDocument.value.body;
}

/** Embedded images (`cid:`) and fonts are blocked too, but loading images wouldn't bring them. */
function reportBlockedImage(event: SecurityPolicyViolationEvent) {
  if (
    event.effectiveDirective === 'img-src' &&
    /^https?:/.test(event.blockedURI)
  ) {
    emit('imagesBlocked');
  }
}

function updateHeight() {
  const doc = iframe.value?.contentDocument;
  if (!doc) return;

  iframeHeight.value = Math.max(
    doc.body.scrollHeight,
    doc.documentElement.scrollHeight,
    doc.body.offsetHeight,
    doc.documentElement.offsetHeight,
  );
}

function onIframeLoad() {
  resizeObserver?.disconnect();

  const doc = iframe.value?.contentDocument;
  if (doc?.location.pathname !== FRAME_PATH) return;

  frameDocument = doc;
  doc.addEventListener('securitypolicyviolation', reportBlockedImage);
  writeEmail(doc);
  updateHeight();

  // Also handles late-loading images and layout changes.
  resizeObserver = new ResizeObserver(updateHeight);
  resizeObserver.observe(doc.documentElement);
  resizeObserver.observe(doc.body);
}

watch(emailDocument, () => {
  if (frameDocument) writeEmail(frameDocument);
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
});
</script>

<template>
  <!-- A new frame per page: changing `src` would add a browser history entry. -->
  <iframe
    :key="frameSrc"
    ref="iframe"
    :src="frameSrc"
    :style="{
      width: '100%',
      height: `${iframeHeight}px`,
      border: '0',
    }"
    allow="
      geolocation 'none';
      camera 'none';
      microphone 'none';
      payment 'none';
      usb 'none';
    "
    sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
    referrerpolicy="no-referrer"
    :title="$t('email.content.iframeTitle')"
    @load="onIframeLoad"
  />
</template>
