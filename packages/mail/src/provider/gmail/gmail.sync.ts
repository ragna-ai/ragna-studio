import type { GmailHistoryListResponse, GmailHistoryMessageStub } from './gmail.types';

export interface GmailAggregatedChange {
  type: 'added' | 'flagsChanged' | 'deleted';
  messageId: string;
  threadId: string;
  labelIds: string[];
}

export function aggregateHistoryPage(
  page: GmailHistoryListResponse,
  changes: Map<string, GmailAggregatedChange>,
): void {
  for (const record of page.history ?? []) {
    for (const added of record.messagesAdded ?? []) {
      changes.set(added.message.id, toAggregatedChange('added', added.message));
    }

    for (const labelAdded of record.labelsAdded ?? []) {
      upsertFlagsChanged(changes, labelAdded.message);
    }

    for (const labelRemoved of record.labelsRemoved ?? []) {
      upsertFlagsChanged(changes, labelRemoved.message);
    }

    for (const deleted of record.messagesDeleted ?? []) {
      changes.set(deleted.message.id, toAggregatedChange('deleted', deleted.message));
    }
  }
}

function upsertFlagsChanged(
  changes: Map<string, GmailAggregatedChange>,
  message: GmailHistoryMessageStub,
): void {
  const existing = changes.get(message.id);

  // `added` and `deleted` stick; only the labels are refreshed.
  if (existing) {
    existing.labelIds = message.labelIds ?? [];
    return;
  }

  changes.set(message.id, toAggregatedChange('flagsChanged', message));
}

function toAggregatedChange(
  type: GmailAggregatedChange['type'],
  message: GmailHistoryMessageStub,
): GmailAggregatedChange {
  return {
    type,
    messageId: message.id,
    threadId: message.threadId,
    labelIds: message.labelIds ?? [],
  };
}
