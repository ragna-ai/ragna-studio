<script setup lang="ts">
import SidebarItem from '~/components/sidebar/SidebarItem.vue';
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

// Refs
// Keeps "Sync error" in place while a retry runs, so the footer doesn't jump.
const settledSyncState = ref<EmailAccountSyncState>('idle');

// Computed
// `isManualAccountSyncActive` covers the time between the request and the
// worker's start, and a sync that ends between two polls.
const isSyncing = computed(
  () =>
    props.account.syncState === 'syncing' ||
    isSyncPending.value ||
    isManualAccountSyncActive.value,
);
const needsReconnect = computed(
  () => props.account.syncState === 'reauth_required' && !isSyncing.value,
);
const hasSyncError = computed(() => settledSyncState.value === 'error');
const status = useEmailSyncStatus(
  () => (needsReconnect.value ? 'reauth_required' : settledSyncState.value),
  () => props.account.lastSyncedAt,
);
const refreshLabel = computed(() =>
  isSyncing.value ? t('email.sync.syncing') : t('email.sidebar.checkNewMail'),
);
// The collapsed sidebar has no status line, so the button's name carries the error.
const collapsedRefreshLabel = computed(() =>
  hasSyncError.value
    ? `${status.value.label} · ${refreshLabel.value}`
    : refreshLabel.value,
);

// Watchers
watch(
  () => props.account.syncState,
  (syncState) => {
    if (syncState !== 'syncing') settledSyncState.value = syncState;
  },
  { immediate: true },
);

// Functions
function handleRefresh() {
  if (isSyncing.value) return;
  syncAccount();
}
</script>

<template>
  <TooltipProvider :delay-duration="300">
    <div class="-mx-2 flex flex-col gap-1 border-t p-2">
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
                :aria-label="collapsedRefreshLabel"
                @click="handleRefresh"
              >
                <template #leading>
                  <Icon
                    :name="
                      hasSyncError && status.icon
                        ? status.icon
                        : 'hugeicons:refresh'
                    "
                    class="size-3.5"
                    :class="hasSyncError ? status.iconClass : 'text-icon'"
                  />
                </template>
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="right">
            {{ needsReconnect ? status.label : collapsedRefreshLabel }}
          </TooltipContent>
        </Tooltip>
      </div>
      <!-- 11px and an 18px icon box line up with the Settings row below. -->
      <p
        v-else-if="(needsReconnect || hasSyncError) && status.icon"
        class="flex h-8 items-center gap-2.75 px-2.75 text-caption text-foreground"
      >
        <span class="flex w-4.5 shrink-0 justify-center">
          <Icon
            :name="status.icon"
            class="size-3.5"
            :class="status.iconClass"
          />
        </span>
        {{ status.label }}
      </p>
      <div class="flex items-center gap-1">
        <ul class="min-w-0 flex-1">
          <SidebarItem
            to="/settings/mail"
            icon="hugeicons:settings-01"
            :label="t('email.sidebar.settings')"
            :collapsed="props.collapsed"
          />
        </ul>
        <Tooltip v-if="!props.collapsed && !needsReconnect">
          <TooltipTrigger as-child>
            <!-- The margin lines the icon up with the counts of the rows above. -->
            <span class="mr-1.5 flex shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                class="text-icon"
                leading-icon="hugeicons:refresh"
                :loading="isSyncing"
                :aria-label="refreshLabel"
                @click="handleRefresh"
              />
            </span>
          </TooltipTrigger>
          <TooltipContent>{{ refreshLabel }}</TooltipContent>
        </Tooltip>
      </div>
    </div>
  </TooltipProvider>
</template>
