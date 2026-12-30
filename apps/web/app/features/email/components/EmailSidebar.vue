<script setup lang="ts">
import { Button } from '~/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';
import EmailNavRow from '~/features/email/components/EmailNavRow.vue';
import EmailSyncLine from '~/features/email/components/EmailSyncLine.vue';
import { MAIL_NAV_FOLDERS } from '~/features/email/lib/threads/email-folders';
import type { MailNavFolderId } from '~/features/email/lib/threads/email-folders';
import type {
  EmailAccount,
  EmailCategory,
  EmailFolder,
} from '~/features/email/types';

// Props
const props = defineProps<{
  account: EmailAccount;
  categories: EmailCategory[];
  labels: string[];
  folder: EmailFolder | null;
  categoryId: string | null;
  labelId: string | null;
  isSearching: boolean;
  isDraftsView: boolean;
  draftsCount: number;
  hasAgentDrafts: boolean;
  isComposing: boolean;
  /** Shows the rail instead of the full nav. */
  collapsed: boolean;
  /** True while there is no room to open the nav. */
  isNarrow: boolean;
}>();

// Emits
const emit = defineEmits<{
  compose: [];
  toggleFold: [];
  selectFolder: [EmailFolder];
  selectDrafts: [];
  selectCategory: [string];
  selectLabel: [string];
}>();

// Composables
const { t } = useI18n();

// Computed
const toggleLabel = computed(() =>
  props.collapsed ? t('email.nav.expand') : t('email.nav.collapse'),
);

// Functions
function isActiveFolder(id: MailNavFolderId): boolean {
  if (id === 'drafts') return props.isDraftsView;
  return (
    !props.isSearching &&
    props.folder === id &&
    !props.categoryId &&
    !props.labelId
  );
}

function selectNavFolder(id: MailNavFolderId) {
  if (id === 'drafts') {
    emit('selectDrafts');
    return;
  }
  emit('selectFolder', id);
}
</script>

<template>
  <SidebarShell
    :collapsed="props.collapsed"
    class="border-r bg-surface-subtle"
    :aria-label="t('email.nav.label')"
  >
    <template #header>
      <TooltipProvider :delay-duration="300">
        <div
          class="-mx-2 flex h-topbar items-center gap-2 border-b px-2"
          :class="{ 'justify-center': props.collapsed }"
        >
          <span
            v-if="!props.collapsed"
            class="ml-2.75 truncate text-body font-medium"
          >
            {{ t('email.pageTitle') }}
          </span>
          <Tooltip v-if="!props.isNarrow" ignore-non-keyboard-focus>
            <TooltipTrigger as-child>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                class="text-icon"
                :class="{ 'ml-auto': !props.collapsed }"
                :aria-label="toggleLabel"
                @click="emit('toggleFold')"
              >
                <Icon
                  :name="
                    props.collapsed
                      ? 'hugeicons:panel-left-close'
                      : 'hugeicons:panel-left-open'
                  "
                  class="size-4"
                />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{{ toggleLabel }}</TooltipContent>
          </Tooltip>
        </div>
        <div class="flex justify-center pt-3 pb-4">
          <Tooltip :disabled="!props.collapsed">
            <TooltipTrigger as-child>
              <Button
                type="button"
                variant="outline"
                :size="props.collapsed ? 'icon' : 'default'"
                :class="{ 'w-full justify-start': !props.collapsed }"
                leading-icon="hugeicons:pencil-edit-02"
                :loading="props.isComposing"
                :aria-label="
                  props.collapsed ? t('email.sidebar.compose') : undefined
                "
                @click="emit('compose')"
              >
                <template v-if="!props.collapsed">
                  {{ t('email.sidebar.compose') }}
                </template>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">
              {{ t('email.sidebar.compose') }}
            </TooltipContent>
          </Tooltip>
        </div>
      </TooltipProvider>
    </template>

    <nav :aria-label="t('email.nav.label')" class="pb-4">
      <SidebarGroup :collapsed="props.collapsed">
        <EmailNavRow
          v-for="item in MAIL_NAV_FOLDERS"
          :key="item.id"
          :label="t(item.labelKey)"
          :active="isActiveFolder(item.id)"
          :collapsed="props.collapsed"
          :rail-notice="
            item.id === 'drafts' && props.hasAgentDrafts
              ? t('email.nav.agentDraftsWaiting')
              : undefined
          "
          @select="selectNavFolder(item.id)"
        >
          <template #icon>
            <Icon :name="item.icon" class="sidebar-row-icon" />
          </template>
          <template #trailing>
            <span
              v-if="item.id === 'drafts' && props.draftsCount > 0"
              class="text-caption text-muted-foreground tabular-nums"
            >
              {{ props.draftsCount }}
            </span>
          </template>
        </EmailNavRow>
      </SidebarGroup>

      <SidebarGroup
        v-if="props.categories.length > 0"
        :label="t('email.sidebar.categories')"
        :collapsed="props.collapsed"
        :class="{ 'mt-8.5': !props.collapsed }"
      >
        <EmailNavRow
          v-for="category in props.categories"
          :key="category.id"
          :label="category.name"
          :active="!props.isSearching && props.categoryId === category.id"
          :collapsed="props.collapsed"
          @select="emit('selectCategory', category.id)"
        >
          <template #icon>
            <span
              class="my-1.25 size-2 rounded-full"
              :style="{ backgroundColor: category.color }"
            />
          </template>
          <template #trailing>
            <TooltipProvider v-if="category.autoDraft">
              <Tooltip>
                <TooltipTrigger as-child>
                  <span class="flex">
                    <Icon
                      name="hugeicons:sparkles"
                      class="size-3.5 text-icon"
                    />
                    <span class="sr-only">
                      {{ t('email.nav.agentDraftsReplies') }}
                    </span>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="right">
                  {{ t('email.nav.agentDraftsReplies') }}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </template>
        </EmailNavRow>
      </SidebarGroup>

      <SidebarGroup
        v-if="props.labels.length > 0"
        :label="t('email.sidebar.labels')"
        :collapsed="props.collapsed"
        :class="{ 'mt-8.5': !props.collapsed }"
      >
        <EmailNavRow
          v-for="label in props.labels"
          :key="label"
          :label="label"
          :active="!props.isSearching && props.labelId === label"
          :collapsed="props.collapsed"
          @select="emit('selectLabel', label)"
        >
          <template #icon>
            <Icon name="hugeicons:tag-01" class="sidebar-row-icon" />
          </template>
        </EmailNavRow>
      </SidebarGroup>
    </nav>

    <template #footer>
      <div class="-mx-2 flex flex-col gap-1 border-t p-2">
        <EmailSyncLine :account="props.account" :collapsed="props.collapsed" />
        <ul>
          <SidebarItem
            to="/settings/mail"
            icon="hugeicons:settings-01"
            :label="t('email.sidebar.settings')"
            :collapsed="props.collapsed"
          />
        </ul>
      </div>
    </template>
  </SidebarShell>
</template>
