<script setup lang="ts">
import { useQueryClient } from '@tanstack/vue-query';
import EditConflictAlert from '~/components/EditConflictAlert.vue';
import StatusSaveButton from '~/components/status/StatusSaveButton.vue';
import type { SaveStatus } from '~/components/status/StatusSaveButton.vue';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
import { useVersionedAutosave } from '~/composables/autosave/useAutosave';
import { Button } from '~/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import { Textarea } from '~/components/ui/textarea';
import { useGetIntegrationConnections } from '~/features/integrations/composables/useIntegrationApi';
import SocialPostEditorAlert from '~/features/social/components/SocialPostEditorAlert.vue';
import SocialPostEditorHeader from '~/features/social/components/SocialPostEditorHeader.vue';
import SocialPostMediaList from '~/features/social/components/SocialPostMediaList.vue';
import SocialPostPreview from '~/features/social/components/SocialPostPreview.vue';
import type {
  SocialPost,
  SocialPostConnection,
} from '~/features/social/composables/useSocialPostApi';
import {
  SOCIAL_POST_MAX_CONTENT_LENGTH,
  socialPostKeys,
  useCacheSocialPostContent,
  useCreateSocialPost,
  useDeleteSocialPost,
  usePublishSocialPost,
  useUpdateSocialPost,
  useUploadSocialPostMedia,
} from '~/features/social/composables/useSocialPostApi';
import { useOpenInWorkspace } from '~/features/workspace/composables/useOpenInWorkspace';

// Props
interface Props {
  /** Null on the create page: the draft is created on the first input. */
  post: SocialPost | null;
}
const props = defineProps<Props>();

/** Text the create page hands to the new post's page, so nothing typed during the switch is lost. */
interface DraftHandoff {
  postId: string;
  content: string;
}

// Refs
const draftHandoff = useState<DraftHandoff | null>(
  'social-editor-draft-handoff',
  () => null,
);
const queuedFiles = ref<File[]>([]);
const isCreatingDraft = ref(false);
const createdPostId = ref<string | null>(null);
const textareaRef = useTemplateRef('textareaRef');
const conflictAlertRef = useTemplateRef('conflictAlertRef');

// Composables
const { t, n } = useI18n();
const { confirm } = useConfirmDialog();
const queryClient = useQueryClient();
const workspaceId = useActiveWorkspaceId();
// The post's workspace, also for a retry after the user switched to another one.
const postWorkspaceId = workspaceId.value;
const { data: connectionsData, isPending: isLoadingConnections } =
  useGetIntegrationConnections();
const { mutateAsync: createPost } = useCreateSocialPost();
const { mutateAsync: updatePost } = useUpdateSocialPost();
const { mutateAsync: deletePost } = useDeleteSocialPost();
const { mutate: publishPost, isPending: isPublishRequestPending } =
  usePublishSocialPost();
const { mutate: uploadMedia } = useUploadSocialPostMedia();
const cacheContent = useCacheSocialPostContent();
const openInWorkspace = useOpenInWorkspace();

const {
  restoredValue,
  status: autosaveStatus,
  markChanged,
  saveNow,
  discardAndStop,
  conflict,
  isKeepingMine,
  keepMine,
  loadCurrent,
  acceptStored,
} = useVersionedAutosave({
  baseVersion: props.post?.contentVersion,
  // The create page never saves through this, so nothing is left behind under `new`.
  autosaveKey: autosaveKeys.socialPost(props.post?.id ?? 'new'),
  getItemName: () => firstLine.value || undefined,
  getValue: () => content.value,
  save: async (value, expectedContentVersion) => {
    // The API rejects empty content on update, so a cleared text stays unsaved.
    if (!props.post || value.trim() === '') {
      return undefined;
    }
    const { post } = await updatePost({
      workspaceId: postWorkspaceId,
      id: props.post.id,
      content: value,
      expectedContentVersion,
    });
    return post.contentVersion;
  },
  openItem: () =>
    openInWorkspace(postWorkspaceId, `/social/${props.post?.id ?? ''}`),
});

const content: Ref<string> = ref(restoredValue ?? props.post?.content ?? '');

// Computed
const canEdit = computed(() => !props.post || props.post.status === 'draft');
const canDelete = computed(
  () => !!props.post && props.post.status !== 'publishing',
);
const activeLinkedInConnection = computed<SocialPostConnection | null>(() => {
  const connection = connectionsData.value?.connections.find(
    (item) => item.provider === 'linkedin' && item.status === 'active',
  );
  if (!connection) {
    return null;
  }
  return {
    id: connection.id,
    externalEmail: connection.externalEmail,
    displayName: connection.displayName,
  };
});
const account = computed(
  () => props.post?.connection ?? activeLinkedInConnection.value,
);
const accountName = computed(
  () => account.value?.displayName ?? account.value?.externalEmail ?? '',
);
const isLinkedInMissing = computed(
  () =>
    !isLoadingConnections.value &&
    activeLinkedInConnection.value === null &&
    props.post?.status !== 'published',
);
const isPublishing = computed(
  () => isPublishRequestPending.value || props.post?.status === 'publishing',
);
const canPublish = computed(
  () =>
    !!props.post &&
    !conflict.value &&
    content.value.trim() !== '' &&
    activeLinkedInConnection.value !== null,
);
// Nothing here blocks saving, so the button never needs a blocked state.
const saveStatus = computed<SaveStatus>(() =>
  autosaveStatus.value === 'blocked' ? 'saved' : autosaveStatus.value,
);
const firstLine = computed(
  () =>
    content.value
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean) ?? '',
);
const conflictTitle = computed(() =>
  conflict.value?.isReplaceable
    ? t('common.editConflict.postTitle')
    : t('common.editConflict.notDraftTitle'),
);
const crumbs = computed<PageCrumb[]>(() => [
  { label: t('social.list.title'), to: '/social' },
  {
    label: props.post
      ? firstLine.value || t('social.list.emptyContent')
      : t('social.create.title'),
  },
]);

// Functions
function focusTextEnd() {
  const element = textareaRef.value?.$el;
  if (!(element instanceof HTMLTextAreaElement)) {
    return;
  }
  element.focus();
  element.setSelectionRange(element.value.length, element.value.length);
}

function handleLoadCurrent() {
  const current = loadCurrent();
  if (!current || !props.post) {
    return;
  }
  content.value = current.text;
  cacheContent(postWorkspaceId, props.post.id, current.text, current.version);
  void nextTick(focusTextEnd);
}

function handleKeepMine() {
  focusTextEnd();
  void keepMine();
}

function handleSaveButton() {
  if (conflict.value) {
    conflictAlertRef.value?.focus();
    return;
  }
  void saveNow();
}

function uploadFiles(postId: string, files: File[]) {
  files.forEach((file) => uploadMedia({ postId, file }));
}

/** Creates the draft, then moves to its page with the text and queued images. */
async function createDraft() {
  if (isCreatingDraft.value) {
    return;
  }
  isCreatingDraft.value = true;
  try {
    const { post: created } = await createPost(content.value);
    queryClient.setQueryData(
      socialPostKeys.detail(workspaceId.value, created.id),
      { post: created },
    );
    uploadFiles(created.id, queuedFiles.value);
    createdPostId.value = created.id;
    await navigateTo(`/social/${created.id}`, { replace: true });
  } catch {
    isCreatingDraft.value = false;
  }
}

function handleInput(value: string | number) {
  content.value = String(value);
  if (!props.post) {
    void createDraft();
    return;
  }
  markChanged();
}

function handleAddFiles(files: File[]) {
  if (props.post) {
    uploadFiles(props.post.id, files);
    return;
  }
  queuedFiles.value.push(...files);
  void createDraft();
}

async function handlePublish() {
  if (!props.post) {
    return;
  }
  const confirmed = await confirm({
    title: t('social.publishConfirm.title'),
    message: t('social.publishConfirm.text', { account: accountName.value }),
    confirmLabel: t('social.publish'),
    cancelLabel: t('common.cancel'),
  });
  if (!confirmed || !(await saveNow())) {
    return;
  }
  publishPost(props.post.id);
}

async function handleDelete() {
  if (!props.post) {
    return;
  }
  const confirmed = await confirm({
    title: t('social.deleteConfirm.title'),
    message:
      props.post.status === 'published'
        ? t('social.deleteConfirm.published')
        : t('social.deleteConfirm.draft'),
    confirmLabel: t('common.delete'),
    cancelLabel: t('common.cancel'),
    variant: 'destructive',
  });
  if (!confirmed) {
    return;
  }
  try {
    await deletePost(props.post.id);
  } catch {
    return;
  }
  discardAndStop();
  await navigateTo('/social');
}

// Hooks
// Newer text read from the server, e.g. when the user returns to the tab.
watch(
  () => props.post?.contentVersion,
  (version) => {
    if (props.post && acceptStored(props.post.content, version)) {
      content.value = props.post.content;
    }
  },
);

// Read on mount, not in setup: the create page writes the handoff while it unmounts,
// which can come after this page's setup.
onMounted(async () => {
  const handoff = draftHandoff.value;
  draftHandoff.value = null;
  const isHandedOver = !!props.post && handoff?.postId === props.post.id;
  if (handoff && isHandedOver && handoff.content !== content.value) {
    content.value = handoff.content;
    markChanged();
  }
  if (canEdit.value && (!props.post || isHandedOver)) {
    await nextTick();
    focusTextEnd();
  }
});

onBeforeUnmount(() => {
  if (createdPostId.value) {
    draftHandoff.value = {
      postId: createdPostId.value,
      content: content.value,
    };
  }
});
</script>

<template>
  <PagePanel fill>
    <template #header>
      <NavTopBar :crumbs="crumbs">
        <template #right>
          <StatusSaveButton
            v-if="post?.status === 'draft' || conflict"
            :status="saveStatus"
            @save="handleSaveButton"
          />
          <DropdownMenu v-if="canDelete">
            <DropdownMenuTrigger as-child>
              <Button
                variant="ghost"
                size="icon"
                leading-icon="hugeicons:more-horizontal"
                :aria-label="t('common.actions')"
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" size="sm">
              <DropdownMenuItem variant="destructive" @click="handleDelete">
                <Icon name="hugeicons:delete-02" />
                {{ t('social.menu.delete') }}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </template>
      </NavTopBar>
    </template>

    <div class="flex h-full min-h-0">
      <div class="min-h-0 min-w-0 flex-1 overflow-y-auto px-page py-page">
        <div class="w-full">
          <SocialPostEditorHeader
            :post="post"
            :can-publish="canPublish"
            :is-publishing="isPublishing"
            :account-name="accountName"
            @publish="handlePublish"
          />

          <EditConflictAlert
            v-if="conflict"
            ref="conflictAlertRef"
            class="sticky top-0 z-10 mt-4"
            :title="conflictTitle"
            :is-replaceable="conflict.isReplaceable"
            :is-keeping="isKeepingMine"
            :is-keep-disabled="content.trim() === ''"
            @load-current="handleLoadCurrent"
            @keep-mine="handleKeepMine"
          />
          <SocialPostEditorAlert
            v-else
            class="mt-4"
            :post="post"
            :is-linked-in-missing="isLinkedInMissing"
          />

          <Textarea
            ref="textareaRef"
            class="mt-6 min-h-18 resize-none rounded-none border-0 bg-transparent p-0 text-chat shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 disabled:text-muted-foreground disabled:opacity-100 md:text-chat dark:bg-transparent"
            :model-value="content"
            :maxlength="SOCIAL_POST_MAX_CONTENT_LENGTH"
            :disabled="!canEdit && !conflict"
            :readonly="!canEdit"
            :placeholder="t('social.editor.contentPlaceholder')"
            :aria-label="t('social.editor.contentPlaceholder')"
            @update:model-value="handleInput"
          />
          <p
            v-if="canEdit"
            class="mt-2 text-right text-mono-sm text-muted-foreground"
          >
            {{ n(content.length) }} / {{ n(SOCIAL_POST_MAX_CONTENT_LENGTH) }}
          </p>

          <SocialPostMediaList
            class="mt-section"
            :post-id="post?.id ?? null"
            :media="post?.media ?? []"
            :editable="canEdit"
            @add-files="handleAddFiles"
          />
        </div>
      </div>

      <aside
        class="min-h-0 min-w-150 flex-1 overflow-y-auto border-l bg-surface-subtle px-6 py-page"
      >
        <div class="mx-auto w-138">
          <div class="flex h-8 items-center justify-between gap-3">
            <div class="flex items-baseline gap-2">
              <h2 class="text-small-strong">{{ t('social.preview.title') }}</h2>
              <span class="text-small text-muted-foreground">
                {{ t('social.preview.feed') }}
              </span>
            </div>
            <Button
              v-if="post?.status === 'published' && post.externalUrl"
              as="a"
              size="sm"
              variant="ghost"
              :href="post.externalUrl"
              target="_blank"
              rel="noopener noreferrer"
              trailing-icon="hugeicons:link-square-02"
            >
              {{ t('social.viewOnLinkedIn') }}
            </Button>
          </div>
          <SocialPostPreview
            class="mt-4"
            :content="content"
            :media="post?.media ?? []"
            :account="account"
            :published-at="post?.publishedAt ?? null"
          />
          <p class="mt-3 text-center text-caption text-muted-foreground">
            {{ t('social.preview.note') }}
          </p>
        </div>
      </aside>
    </div>
  </PagePanel>
</template>
