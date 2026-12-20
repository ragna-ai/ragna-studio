export const contributingUrl = 'https://github.com/ragna-ai/ragna-studio/blob/main/CONTRIBUTING.md';

export const tabLabel = {
  guides: 'User guide',
  selfHosting: 'Self-hosting',
  reference: 'Reference',
  contributing: 'Contributing',
} as const;

export interface DocsTab {
  label: string;
  href: string;
  isExternal: boolean;
  /** Top-level content folders whose pages belong to this tab. */
  directories: readonly string[];
}

export const docsTabs: readonly DocsTab[] = [
  {
    label: tabLabel.guides,
    href: '/getting-started/introduction',
    isExternal: false,
    directories: [
      'getting-started',
      'agents',
      'workflows',
      'email',
      'content',
      'integrations',
      'media',
      'workspaces',
      'account',
    ],
  },
  {
    label: tabLabel.selfHosting,
    href: '/self-hosting',
    isExternal: false,
    directories: ['self-hosting'],
  },
  {
    label: tabLabel.reference,
    href: '/reference/environment-variables',
    isExternal: false,
    directories: ['reference', 'errors'],
  },
  { label: tabLabel.contributing, href: contributingUrl, isExternal: true, directories: [] },
];

export interface DocsTabLink extends DocsTab {
  isActive: boolean;
}

/** The tab strip for a page; the active tab is the one that owns the page's top-level folder. */
export function getDocsTabLinks(currentSlug: string): DocsTabLink[] {
  const topLevelFolder = currentSlug.split('/').filter(Boolean)[0] ?? '';
  return docsTabs.map((tab) => ({ ...tab, isActive: tab.directories.includes(topLevelFolder) }));
}
