<script setup lang="ts">
import { Button } from '~/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';
import { useSyncEmailAccount } from '~/features/email/composables/useEmailAccountApi';
import { useEmailSyncStatus } from '~/features/email/composables/useEmailSyncStatus';
import { isManualAccountSyncActive } from '~/features/email/lib/email-account-sync-poll';
import type {
  EmailAccount,
  EmailAccountSyncState,
} from '~/features/email/types';

// Props
const props = defineProps<{
  account: EmailAccount;
  collapsed: boolean;
}>();

// Composables
const { t } = useI18n();
const { mutate: syncAccount, isPending: isSyncPending } = useSyncEmailAccount();

// Computed
// Three independent reasons the button should show "busy", covering the
// whole job lifetime rather than just the (often shorter) window where the
// cached syncState literally reads 'syncing':
// - `syncState === 'syncing'`: a cron-triggered sync already in flight.
// - `isSyncPending`: the POST /email/account/sync request itself.
// - `isManualAccountSyncActive`: from trigger success until the account
//   query has *observed* the job settle (or the 60s hard-stop), covering
//   the enqueue -> worker-picks-it-up gap and fast syncs that finish
//   between two poll ticks (email-account-sync-poll.ts).
const isSyncing = computed(
  () =>
    props.account.syncState === 'syncing' ||
    isSyncPending.value ||
    isManualAccountSyncActive.value,
);
const syncState = computed<EmailAccountSyncState>(() =>
  isSyncing.value ? 'syncing' : props.account.syncState,
);
const needsReconnect = computed(() => syncState.value === 'reauth_required');
const status = useEmailSyncStatus(
  () => syncState.value,
  () => props.account.lastSyncedAt,
);
// The rail shows no text, so the button's name carries the status and what a click does.
const railButtonLabel = computed(() =>
  isSyncing.value
    ? status.value.label
    : `${status.value.label} · ${t('email.sidebar.syncNow')}`,
);

// Functions
function handleSyncNow() {
  if (isSyncing.value) return;
  syncAccount();
}
</script>

<template>
  <TooltipProvider :delay-duration="300">
    <div v-if="props.collapsed" class="flex h-8 items-center justify-center">
      <Tooltip>
        <TooltipTrigger as-child>
          <span
            v-if="needsReconnect"
            role="img"
            tabindex="0"
            class="flex size-6 items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            :aria-label="status.label"
          >
            <Icon
              name="hugeicons:alert-02"
              class="size-3.5"
              :class="status.iconClass"
            />
          </span>
          <!-- The wrapper keeps the tooltip while the button is disabled. -->
          <span v-else class="flex">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              :loading="isSyncing"
              :aria-label="railButtonLabel"
              @click="handleSyncNow"
            >
              <template #leading>
                <Icon
                  :name="status.icon ?? 'hugeicons:refresh'"
                  class="size-3.5"
                  :class="status.iconClass || 'text-icon'"
                />
              </template>
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent side="right">
          {{ needsReconnect ? status.label : railButtonLabel }}
        </TooltipContent>
      </Tooltip>
    </div>
    <!-- 11px each side lines up with the nav rows' text and trailing icons. -->
    <div v-else class="flex h-8 items-center justify-between gap-2 px-2.75">
      <p
        class="flex items-center gap-2 text-caption"
        :class="status.icon ? 'text-foreground' : 'text-muted-foreground'"
      >
        <span v-if="status.icon" class="flex w-4.5 shrink-0 justify-center">
          <Icon
            :name="status.icon"
            class="size-3.5"
            :class="status.iconClass"
          />
        </span>
        {{ status.label }}
      </p>
      <Tooltip v-if="!needsReconnect">
        <TooltipTrigger as-child>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            class="text-icon"
            leading-icon="hugeicons:refresh"
            :loading="isSyncing"
            :aria-label="t('email.sidebar.syncNow')"
            @click="handleSyncNow"
          />
        </TooltipTrigger>
        <TooltipContent>{{ t('email.sidebar.syncNow') }}</TooltipContent>
      </Tooltip>
    </div>
  </TooltipProvider>
</template>
