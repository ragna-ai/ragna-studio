import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** import.meta.url is dist/index.mjs, where tsdown copies the templates. */
export const templatesDir = resolve(dirname(fileURLToPath(import.meta.url)), 'templates');

export const TRANSACTIONAL_TEMPLATE_FILE = 'transactional.vue';
