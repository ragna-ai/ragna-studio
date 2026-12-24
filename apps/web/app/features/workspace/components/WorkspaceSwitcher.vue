<script setup lang="ts">
import { useTimeoutFn } from '@vueuse/core';
import NavSideToggle from '~/components/nav/NavSideToggle.vue';
import { useGetOrganization } from '~/features/organization/composables/useOrganizationApi';
import WorkspaceCreateDialog from '~/features/workspace/components/WorkspaceCreateDialog.vue';
import WorkspaceManageDialog from '~/features/workspace/components/WorkspaceManageDialog.vue';
import WorkspaceMenuItems from '~/features/workspace/components/WorkspaceMenuItems.vue';
import { useWorkspaceSwitcher } from '~/features/workspace/composables/useWorkspaceSwitcher';
import { useNavSidebarStore } from '~/stores/navsidebar.store';

interface WorkspaceSwitcherProps {
  collapsed?: boolean;
}

const HOVER_OPEN_DELAY_MS = 300;
const HOVER_CLOSE_DELAY_MS = 200;

// Props
const props = withDefaults(defineProps<WorkspaceSwitcherProps>(), {
  collapsed: false,
});

// Refs
const isCreateDialogOpen = ref(false);
const isManageDialogOpen = ref(false);
const isOpen = ref(false);
// Latched on open: changing `modal` under an open menu rebuilds its content.
const openedInRail = ref(false);
// True for a menu opened by hover, until a click or key pins it.
const closesOnLeave = ref(false);
const trigger = useTemplateRef<HTMLButtonElement>('trigger');
const sidebarToggle =
  useTemplateRef<InstanceType<typeof NavSideToggle>>('sidebarToggle');
let focusedBeforeHover: Element | null = null;
let closedByLeave = false;

// Composables
const { t } = useI18n();
const navSidebarStore = useNavSidebarStore();
const { data: organization } = useGetOrganization();
const { workspaces, groups, activeLabel, initials, isActive, switchWorkspace } =
  useWorkspaceSwitcher();
const { start: scheduleOpen, stop: cancelOpen } = useTimeoutFn(
  openByHover,
  HOVER_OPEN_DELAY_MS,
  { immediate: false },
);
const { start: scheduleClose, stop: cancelClose } = useTimeoutFn(
  closeByLeave,
  HOVER_CLOSE_DELAY_MS,
  { immediate: false },
);

// Computed
const mark = computed(() => initials.value.charAt(0).toUpperCase());

// Watchers
watch(() => props.collapsed, cancelHover);

// Functions
function cancelHover() {
  cancelOpen();
  cancelClose();
}

function setOpen(open: boolean) {
  if (open) {
    openedInRail.value = props.collapsed;
    closesOnLeave.value = false;
    closedByLeave = false;
  } else {
    cancelHover();
  }
  isOpen.value = open;
}

function openByHover() {
  focusedBeforeHover = document.activeElement;
  setOpen(true);
  closesOnLeave.value = true;
}

async function closeByLeave() {
  closedByLeave = true;
  setOpen(false);
  // Focusing while the menu still listens would count as an outside interaction.
  await nextTick();
  if (focusedBeforeHover instanceof HTMLElement) {
    focusedBeforeHover.focus({ preventScroll: true });
  }
}

function onPointerEnter(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return;
  cancelClose();
  if (props.collapsed && !isOpen.value) scheduleOpen();
}

function onPointerLeave(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return;
  cancelOpen();
  if (isOpen.value && closesOnLeave.value) scheduleClose();
}

// Runs before reka's own handler, which would toggle the menu closed.
function pinHoverMenu(event: Event) {
  cancelHover();
  if (!isOpen.value || !closesOnLeave.value) return;
  event.preventDefault();
  closesOnLeave.value = false;
  const menuId = trigger.value?.getAttribute('aria-controls');
  if (menuId) document.getElementById(menuId)?.focus();
}

// reka counts a press on the trigger as outside, and then won't focus it on close.
function onInteractOutside(event: Event) {
  if (!(event.target instanceof Node)) return;
  if (trigger.value?.contains(event.target)) event.preventDefault();
}

function onOpenAutoFocus(event: Event) {
  if (closesOnLeave.value) event.preventDefault();
}

function onCloseAutoFocus(event: Event) {
  const expandedFromMenu = openedInRail.value && !props.collapsed;
  if (!expandedFromMenu && !closedByLeave) return;
  event.preventDefault();
  if (expandedFromMenu) sidebarToggle.value?.$el.focus();
}
</script>

<template>
  <DropdownMenu :open="isOpen" :modal="!openedInRail" @update:open="setOpen">
    <div class="relative">
      <DropdownMenuTrigger as-child>
        <button
          ref="trigger"
          type="button"
          class="sidebar-menu-row"
          :class="{
            'pr-8.5': !collapsed,
            'after:absolute after:inset-x-0 after:top-full after:h-1.5':
              collapsed && isOpen,
          }"
          :aria-label="
            activeLabel
              ? t('workspace.switcher.label', { name: activeLabel })
              : undefined
          "
          @pointerenter="onPointerEnter"
          @pointerleave="onPointerLeave"
          @click.capture="pinHoverMenu"
          @keydown.enter.capture="pinHoverMenu"
          @keydown.space.capture="pinHoverMenu"
        >
          <span
            class="flex size-6 shrink-0 items-center justify-center rounded-sm bg-sidebar-primary text-caption font-medium text-sidebar-primary-foreground"
          >
            {{ mark }}
          </span>
          <span v-if="!collapsed" class="flex min-w-0 flex-col text-left">
            <span class="truncate text-body font-medium text-foreground">
              {{ activeLabel }}
            </span>
            <span
              v-if="organization?.name"
              class="truncate text-caption text-muted-foreground"
            >
              {{ organization.name }}
            </span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <NavSideToggle
        v-if="!collapsed"
        ref="sidebarToggle"
        class="absolute top-1/2 right-0 -translate-y-1/2"
        @click="trigger?.focus()"
      />
    </div>
    <DropdownMenuContent
      side="bottom"
      align="start"
      :side-offset="6"
      @pointerenter="onPointerEnter"
      @pointerleave="onPointerLeave"
      @interact-outside="onInteractOutside"
      @open-auto-focus="onOpenAutoFocus"
      @close-auto-focus="onCloseAutoFocus"
    >
      <WorkspaceMenuItems
        :groups="groups"
        :is-active="isActive"
        :show-expand="openedInRail"
        @expand="navSidebarStore.toggleExpanded()"
        @select="switchWorkspace"
        @add="isCreateDialogOpen = true"
        @manage="isManageDialogOpen = true"
      />
    </DropdownMenuContent>
  </DropdownMenu>
  <WorkspaceCreateDialog v-model:open="isCreateDialogOpen" />
  <WorkspaceManageDialog
    v-model:open="isManageDialogOpen"
    :workspaces="workspaces"
  />
</template>
