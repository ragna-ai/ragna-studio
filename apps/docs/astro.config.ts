import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import nimbus, { defineConfig as defineNimbusConfig } from '@cloudflare/nimbus-docs';
import { tableScroll } from '@cloudflare/nimbus-docs/markdown';
import { tabLabel } from './src/lib/nav';

const nimbusConfig = defineNimbusConfig({
  site: 'https://docs.ragna.io',
  title: 'RAGNA Docs',
  description: 'Documentation for RAGNA Studio.',
  locale: 'en',
  github: 'https://github.com/ragna-ai/ragna-studio',
  editPattern: 'https://github.com/ragna-ai/ragna-studio/edit/main/apps/docs/{path}',
  socialImageAlt: 'RAGNA documentation preview',
  sidebar: {
    scope: 'section',
    defaultCollapsed: false,
    items: [
      {
        label: tabLabel.guides,
        items: [
          {
            label: 'Getting started',
            autogenerate: { directory: 'getting-started' },
          },
          { label: 'Agents', autogenerate: { directory: 'agents' } },
          { label: 'Workflows', autogenerate: { directory: 'workflows' } },
          { label: 'Email', autogenerate: { directory: 'email' } },
          { label: 'Datasets, tasks and documents', autogenerate: { directory: 'content' } },
          { label: 'AI images, videos and posts', autogenerate: { directory: 'media' } },
          { label: 'Workspaces', autogenerate: { directory: 'workspaces' } },
          { label: 'Integrations', autogenerate: { directory: 'integrations' } },
          { label: 'Account', autogenerate: { directory: 'account' } },
        ],
      },
      {
        label: tabLabel.selfHosting,
        items: [
          { label: 'Overview', link: '/self-hosting' },
          'self-hosting/architecture',
          {
            label: 'Install',
            autogenerate: { directory: 'self-hosting/install-options' },
          },
          {
            label: 'Configure',
            items: [
              'self-hosting/configuration',
              'self-hosting/storage',
              'self-hosting/optional-providers',
              'self-hosting/reverse-proxy',
              'self-hosting/white-labeling',
            ],
          },
          {
            label: 'Security',
            items: ['self-hosting/sign-in-and-access', 'self-hosting/security'],
          },
          {
            label: 'Operate',
            items: ['self-hosting/upgrades-and-backups', 'self-hosting/troubleshooting'],
          },
        ],
      },
      {
        label: tabLabel.reference,
        items: [
          'reference/environment-variables',
          { label: 'API errors', autogenerate: { directory: 'errors' } },
        ],
      },
      {
        label: tabLabel.contributing,
        items: [
          { label: 'Overview', link: '/contributing' },
          'contributing/code-structure',
          'contributing/issue-priorities',
        ],
      },
    ],
  },
});

export default defineConfig({
  // nimbus:adapter
  output: 'static',
  // Slashless URLs; wrangler.jsonc's html_handling redirects the old slashed ones.
  trailingSlash: 'never',
  build: { format: 'file' },
  redirects: {
    '/getting-started/workspaces': '/workspaces',
    '/getting-started/sign-in': '/account/sign-in',
    '/integrations/email': '/email',
    '/integrations/social-posts': '/media/social-posts',
    '/getting-started/dashboard-and-navigation': '/account/settings',
    '/workflows/team-node': '/workflows/agent-teams',
  },
  // Tailwind v4 via its Vite plugin (the integration Astro recommends for
  // Tailwind v4 — replaces the PostCSS plugin, which doesn't build under
  // Astro 7's Vite 8 bundler).
  vite: {
    plugins: [tailwindcss()],
  },
  // Hover-prefetch link targets so full-page navigations feel instant without
  // a client-side router.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
  integrations: [
    nimbus(nimbusConfig, {
      // Authoring rules are opt-in by design — your repo, your taste. The
      // two below are the load-bearing pair: frontmatter has to validate
      // against the content schema for the page to render properly, and
      // broken internal links are 404s for your readers. Add the others
      // (heading hierarchy, code-block language, style, etc.) when you're
      // ready to enforce them — see `nimbus-docs lint --help`.
      rules: {
        'nimbus/frontmatter-shape': 'error',
        'nimbus/internal-link': 'error',
      },
      // Wrap wide tables so they scroll instead of overflowing the page
      // (styled by `.nb-table-scroll` in src/styles/prose.css).
      markdown: {
        hastPlugins: [tableScroll()],
      },
    }),
  ],
});
