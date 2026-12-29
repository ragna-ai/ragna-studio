import { describe, it } from 'node:test';
import { RuleTester } from 'oxlint/plugins-dev';
import comments from './comments.mjs';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } });

ruleTester.run('attached-jsdoc', comments.rules['attached-jsdoc'], {
  valid: [
    '/** The limit of a page. */\nexport const LIMIT = 10;',
    'const a = 1;\n\n// --- Account ---\n\nexport const LIMIT = 10;',
    'interface Page {\n  // Paging\n\n  limit: number;\n}',
    '// Not exported.\nconst LIMIT = 10;',
  ],
  invalid: [
    {
      code: 'const a = 1;\n\n// The limit of a page.\nexport const LIMIT = 10;',
      output: 'const a = 1;\n\n/** The limit of a page. */\nexport const LIMIT = 10;',
      errors: [{ messageId: 'preferJsdoc' }],
    },
    {
      code: 'const a = 1;\n\n// --- Page ---\n\n// The limit of a page.\nexport const LIMIT = 10;',
      output:
        'const a = 1;\n\n// --- Page ---\n\n/** The limit of a page. */\nexport const LIMIT = 10;',
      errors: [{ messageId: 'preferJsdoc' }],
    },
    {
      code: 'interface Page {\n  // Rows per page.\n  limit: number;\n}',
      output: 'interface Page {\n  /** Rows per page. */\n  limit: number;\n}',
      errors: [{ messageId: 'preferJsdoc' }],
    },
  ],
});
