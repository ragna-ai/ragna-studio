import type {
  EmailIntegrationId,
  EmailParticipant,
  EmailThreadSummary,
} from '~/features/email/types';

export function formatParticipant(participant: EmailParticipant): string {
  return participant.name?.trim() || participant.email;
}

export function formatParticipantList(
  participants: EmailParticipant[],
): string {
  const firstParticipant = participants.at(0);
  if (!firstParticipant) return 'Unknown';
  return formatParticipant(firstParticipant);
}

export function formatAllParticipants(
  participants: EmailParticipant[],
): string {
  return participants.map(formatParticipant).join(', ');
}

export function participantInitials(participant: EmailParticipant): string {
  const source =
    participant.name?.trim() || participant.email.split('@')[0] || '?';
  const parts = source.split(/[\s.]+/).filter(Boolean);
  const initials =
    parts.length > 1 ? `${parts[0]?.[0]}${parts[1]?.[0]}` : source.slice(0, 2);
  return initials.toUpperCase();
}

export interface ThreadSender {
  name: string;
  /** The account's own address took part next to someone else. */
  includesMe: boolean;
}

export function threadSender(
  participants: EmailParticipant[],
  ownEmail: string,
): ThreadSender {
  const others = participants.filter(
    (participant) => participant.email.toLowerCase() !== ownEmail.toLowerCase(),
  );
  const sender = others[0] ?? participants[0];
  return {
    name: sender ? formatParticipant(sender) : '',
    includesMe: others.length > 0 && others.length < participants.length,
  };
}

export type ResultFolder = 'trashed' | 'spam' | 'sent' | 'archived';

/** Only when it is certain. */
export function resultFolder(
  thread: EmailThreadSummary,
  integrationId: EmailIntegrationId,
): ResultFolder | null {
  // Outlook threads don't carry their folder.
  if (integrationId !== 'gmail') return null;
  const labels = new Set(thread.labelIds);
  if (labels.has('INBOX')) return null;
  if (labels.has('TRASH')) return 'trashed';
  if (labels.has('SPAM')) return 'spam';
  // A longer sent thread may be sent or archived.
  if (labels.has('SENT')) return thread.messageCount === 1 ? 'sent' : null;
  return 'archived';
}

export interface ThreadToggleAction {
  labelKey: string;
  icon: `hugeicons:${string}`;
}

export function readToggleAction(isUnread: boolean): ThreadToggleAction {
  return isUnread
    ? {
        labelKey: 'email.thread.actions.markRead',
        icon: 'hugeicons:mail-open-01',
      }
    : {
        labelKey: 'email.thread.actions.markUnread',
        icon: 'hugeicons:mail-01',
      };
}

export function starToggleAction(isStarred: boolean): ThreadToggleAction {
  return {
    labelKey: isStarred
      ? 'email.thread.actions.unstar'
      : 'email.thread.actions.star',
    icon: 'hugeicons:star',
  };
}

/** The 32px on the left are the gutter for the unread dot and the checkbox. */
export const MAIL_ROW_BUTTON_CLASS =
  'flex w-full min-w-0 flex-col pt-3 pr-4 pb-2.75 pl-8 text-left outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-ring';

export const MAIL_DRAFT_PANEL_CLASS =
  'flex min-h-0 flex-col overflow-hidden rounded-lg border bg-background';
