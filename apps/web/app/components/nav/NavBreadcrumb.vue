<script setup lang="ts">
const props = defineProps<{ crumbs?: PageCrumb[] }>();

const route = useRoute();
const { getAllItems } = useNavItems();

function isInSection(path: string): boolean {
  if (path === '/') return route.path === '/';
  return route.path === path || route.path.startsWith(`${path}/`);
}

const isTooltipOpen = ref(false);
const isLastCrumbTruncated = ref(false);

// The full name only helps when the text is cut off.
function checkTruncation(event: Event) {
  const element = event.currentTarget;
  isLastCrumbTruncated.value =
    element instanceof HTMLElement && element.scrollWidth > element.clientWidth;
}

function updateTooltipOpen(isOpen: boolean) {
  isTooltipOpen.value = isOpen && isLastCrumbTruncated.value;
}

const shownCrumbs = computed<PageCrumb[]>(() => {
  const pageCrumbs = (props.crumbs ?? []).filter((crumb) => crumb.label !== '');
  if (pageCrumbs.length > 0) return pageCrumbs;
  const section = getAllItems().find((item) => isInSection(item.path));
  return section ? [{ label: section.label }] : [];
});
</script>

<template>
  <Breadcrumb class="min-w-0">
    <BreadcrumbList class="flex-nowrap gap-1 text-body sm:gap-1">
      <template v-for="(crumb, index) in shownCrumbs" :key="index">
        <BreadcrumbItem class="min-w-0 not-last:shrink-0">
          <TooltipProvider v-if="index === shownCrumbs.length - 1">
            <Tooltip :open="isTooltipOpen" @update:open="updateTooltipOpen">
              <TooltipTrigger as-child>
                <BreadcrumbPage
                  @pointerenter="checkTruncation"
                  @focus="checkTruncation"
                  class="block max-w-80 min-w-0 truncate font-medium text-foreground"
                >
                  <slot name="current" :label="crumb.label">
                    {{ crumb.label }}
                  </slot>
                </BreadcrumbPage>
              </TooltipTrigger>
              <TooltipContent>{{ crumb.label }}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <BreadcrumbLink
            v-else-if="crumb.to"
            as-child
            class="text-muted-foreground"
          >
            <NuxtLinkLocale :to="crumb.to">{{ crumb.label }}</NuxtLinkLocale>
          </BreadcrumbLink>
          <span v-else class="text-muted-foreground">{{ crumb.label }}</span>
        </BreadcrumbItem>
        <BreadcrumbSeparator
          v-if="index < shownCrumbs.length - 1"
          class="text-icon"
        >
          <Icon name="hugeicons:arrow-right-01" class="size-3.5" />
        </BreadcrumbSeparator>
      </template>
    </BreadcrumbList>
  </Breadcrumb>
</template>
