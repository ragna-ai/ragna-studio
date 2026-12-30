import type { EmailThreadListFilters } from '~/features/email/types';

export const emailKeys = {
  account: () => ['email', 'account'] as const,
  connect: () => ['email', 'connect'] as const,
  categories: () => ['email', 'categories'] as const,
  categoryUpdate: () => ['email', 'category-update'] as const,
  autoDraftSenders: () => ['email', 'auto-draft-senders'] as const,
  // vue-query deeply unrefs queryKey elements, so passing the ref keeps the key reactive.
  threads: (filters: MaybeRefOrGetter<EmailThreadListFilters>) =>
    ['email', 'threads', filters] as const,
  // Null ids only back disabled queries.
  thread: (threadId: MaybeRefOrGetter<string | null>) =>
    ['email', 'thread', threadId] as const,
  search: (query: MaybeRefOrGetter<string>) =>
    ['email', 'search', query] as const,
  drafts: (threadId: MaybeRefOrGetter<string | null>) =>
    ['email', 'drafts', threadId] as const,
  draft: (draftId: MaybeRefOrGetter<string | null>) =>
    ['email', 'draft', draftId] as const,
  allDrafts: () => ['email', 'drafts', 'all'] as const,
  attachments: (messageId: MaybeRefOrGetter<string>) =>
    ['email', 'attachments', messageId] as const,
};
