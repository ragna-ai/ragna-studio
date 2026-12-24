import type { EmailFolder } from '~/features/email/types';

/** Drafts lists drafts, not threads, so it is no `EmailFolder` and never reaches the API. */
export type MailNavFolderId = EmailFolder | 'drafts';

export interface MailNavFolder {
  id: MailNavFolderId;
  icon: `hugeicons:${string}`;
  labelKey: string;
}

export const MAIL_NAV_FOLDERS: MailNavFolder[] = [
  { id: 'inbox', icon: 'hugeicons:inbox', labelKey: 'email.folder.inbox' },
  { id: 'starred', icon: 'hugeicons:star', labelKey: 'email.folder.starred' },
  { id: 'sent', icon: 'hugeicons:sent', labelKey: 'email.folder.sent' },
  {
    id: 'drafts',
    icon: 'hugeicons:file-edit',
    labelKey: 'email.sidebar.drafts',
  },
  {
    id: 'archived',
    icon: 'hugeicons:archive',
    labelKey: 'email.folder.archived',
  },
  {
    id: 'trashed',
    icon: 'hugeicons:delete-02',
    labelKey: 'email.folder.trashed',
  },
];
