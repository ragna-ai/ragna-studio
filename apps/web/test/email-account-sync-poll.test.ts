import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accountSyncRefetchIntervalMs,
  IDLE_POLL_INTERVAL_MS,
  isManualAccountSyncActive,
  startAccountSyncForcePoll,
} from '~/features/email/lib/email-account-sync-poll';

const BEFORE = '2026-12-30T10:00:00.000Z';
const AFTER = '2026-12-30T10:05:00.000Z';
const SYNC_POLL_MS = 3000;

describe('accountSyncRefetchIntervalMs', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    // Ends a manual sync a test left open: the module keeps its state.
    vi.advanceTimersByTime(61_000);
    accountSyncRefetchIntervalMs('idle', AFTER);
    vi.useRealTimers();
  });

  it('does not poll before a mailbox is known', () => {
    expect(accountSyncRefetchIntervalMs(undefined, undefined)).toBe(false);
  });

  it.each(['idle', 'error', 'reauth_required'] as const)(
    'polls slowly in the state %s',
    (syncState) => {
      expect(accountSyncRefetchIntervalMs(syncState, BEFORE)).toBe(
        IDLE_POLL_INTERVAL_MS,
      );
    },
  );

  it('keeps polling after every background sync it sees', () => {
    for (const syncedAt of [BEFORE, AFTER]) {
      expect(accountSyncRefetchIntervalMs('syncing', syncedAt)).toBe(
        SYNC_POLL_MS,
      );
      expect(accountSyncRefetchIntervalMs('idle', syncedAt)).toBe(
        IDLE_POLL_INTERVAL_MS,
      );
    }
  });

  it('polls fast after a manual sync until the sync time moves', () => {
    startAccountSyncForcePoll(BEFORE);
    expect(accountSyncRefetchIntervalMs('idle', BEFORE)).toBe(SYNC_POLL_MS);
    expect(isManualAccountSyncActive.value).toBe(true);

    expect(accountSyncRefetchIntervalMs('idle', AFTER)).toBe(
      IDLE_POLL_INTERVAL_MS,
    );
    expect(isManualAccountSyncActive.value).toBe(false);
  });

  it('ends a manual sync that fails', () => {
    startAccountSyncForcePoll(BEFORE);
    accountSyncRefetchIntervalMs('syncing', BEFORE);

    expect(accountSyncRefetchIntervalMs('error', BEFORE)).toBe(
      IDLE_POLL_INTERVAL_MS,
    );
    expect(isManualAccountSyncActive.value).toBe(false);
  });

  it('gives up on a manual sync after a minute', () => {
    startAccountSyncForcePoll(BEFORE);
    vi.advanceTimersByTime(61_000);

    expect(accountSyncRefetchIntervalMs('idle', BEFORE)).toBe(
      IDLE_POLL_INTERVAL_MS,
    );
    expect(isManualAccountSyncActive.value).toBe(false);
  });
});
