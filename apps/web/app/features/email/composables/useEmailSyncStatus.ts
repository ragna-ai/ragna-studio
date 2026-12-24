import type { ComputedRef } from 'vue';
import { useDateTimeFormat } from '~/composables/useDateTimeFormat';
import type { EmailAccountSyncState } from '~/features/email/types';

export interface EmailSyncStatus {
  label: string;
  icon: `hugeicons:${string}` | null;
  iconClass: string;
}

const RELATIVE_TIME_REFRESH_MS = 30_000;

/** Text and icon for a mailbox sync state. Only the icon carries the tone. */
export function useEmailSyncStatus(
  syncState: () => EmailAccountSyncState,
  lastSyncedAt: () => string | null,
): ComputedRef<EmailSyncStatus> {
  const { t } = useI18n();
  const { formatRelative } = useDateTimeFormat();
  const now = useNow({
    scheduler: (tick) => useIntervalFn(tick, RELATIVE_TIME_REFRESH_MS),
  });

  function lastSyncedLabel(): string {
    const syncedAt = lastSyncedAt();
    if (!syncedAt) return t('email.sync.neverSynced');
    return t('email.sync.lastSynced', { date: formatRelative(syncedAt) });
  }

  return computed(() => {
    switch (syncState()) {
      case 'syncing':
        return {
          label: t('email.sync.syncing'),
          icon: null,
          iconClass: '',
        };
      case 'error':
        return {
          label: t('email.sync.error'),
          icon: 'hugeicons:alert-circle',
          iconClass: 'text-status-danger',
        };
      case 'reauth_required':
        return {
          label: t('email.sync.reauthRequired'),
          icon: 'hugeicons:alert-02',
          iconClass: 'text-status-warn',
        };
      default:
        // `formatRelative` reads the clock itself; this re-runs it over time.
        void now.value;
        return { label: lastSyncedLabel(), icon: null, iconClass: '' };
    }
  });
}
