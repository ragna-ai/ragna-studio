import { ref } from 'vue';
import type { EmailAccountSyncState } from '~/features/email/types';

// After "Sync now" the 202 may still say 'idle' and a fast sync can finish between polls, so force polling.

const FORCE_POLL_WINDOW_MS = 60_000;
const FORCE_POLL_INTERVAL_MS = 3000;

let forcePollDeadline = 0;
let hasObservedSyncing = false;
let baselineLastSyncedAt: string | null = null;

export const isManualAccountSyncActive = ref(false);

/** `lastSyncedAt` is the pre-sync baseline for detecting a fast sync. */
export function startAccountSyncForcePoll(lastSyncedAt: string | null): void {
  forcePollDeadline = Date.now() + FORCE_POLL_WINDOW_MS;
  hasObservedSyncing = false;
  baselineLastSyncedAt = lastSyncedAt;
  isManualAccountSyncActive.value = true;
}

function closeForcePollWindow(): void {
  forcePollDeadline = 0;
  isManualAccountSyncActive.value = false;
}

export function accountSyncRefetchIntervalMs(
  syncState: EmailAccountSyncState | undefined,
  lastSyncedAt: string | null | undefined,
): number | false {
  if (syncState === 'syncing') {
    hasObservedSyncing = true;
    return FORCE_POLL_INTERVAL_MS;
  }

  const windowOpen = isManualAccountSyncActive.value;
  const lastSyncedAtAdvanced =
    windowOpen &&
    lastSyncedAt !== undefined &&
    lastSyncedAt !== baselineLastSyncedAt;

  if (hasObservedSyncing || lastSyncedAtAdvanced) {
    closeForcePollWindow();
    return false;
  }

  if (windowOpen && Date.now() < forcePollDeadline) {
    return FORCE_POLL_INTERVAL_MS;
  }

  if (windowOpen) {
    closeForcePollWindow();
  }
  return false;
}
