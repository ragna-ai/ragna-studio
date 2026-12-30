import type { QueryOptionOverrides } from '~/lib/query-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import type { UseQueryOptions } from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import type {
  CreateDocumentRequest,
  DocumentExportFormat,
  DocumentManyResponse,
  DocumentResponse,
  UpdateDocumentRequest,
} from '~/features/document/types';
import {
  documentKeys,
  folderKeys,
} from '~/features/document/composables/queryKeys';
import type { WorkspaceId } from '~/features/document/composables/queryKeys';
import { autosaveMutationOptions } from '~/composables/autosave/autosave-queue';
import { toErrorMessage } from '~/lib/api-error';
import type { ApiFetch } from '~/lib/api-fetch';
import {
  buildExportFilename,
  downloadBlob,
  filenameFromContentDisposition,
} from '~/lib/file-export';

export function useGetDocuments(
  options: QueryOptionOverrides<DocumentManyResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<DocumentManyResponse>({
    queryKey: documentKeys.list(workspaceId),
    queryFn: ({ signal }) =>
      $api<DocumentManyResponse>(
        `/workspace/${toValue(workspaceId)}/document`,
        {
          method: 'GET',
          signal,
        },
      ),
    enabled: () => !!toValue(workspaceId),
    ...options,
  });
}

/** Lists the documents of one folder, or of the top level for `root`. */
export function useGetDocumentsInFolder(
  folderFilter: MaybeRefOrGetter<string>,
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<DocumentManyResponse>({
    queryKey: documentKeys.listInFolder(workspaceId, folderFilter),
    queryFn: ({ signal }) =>
      $api<DocumentManyResponse>(
        `/workspace/${toValue(workspaceId)}/document`,
        {
          method: 'GET',
          query: { folderId: toValue(folderFilter) },
          signal,
        },
      ),
    enabled: () => !!toValue(workspaceId),
  });
}

function documentDetailQueryOptions(
  api: ApiFetch,
  workspaceId: WorkspaceId,
  documentId: MaybeRefOrGetter<string>,
): UseQueryOptions<DocumentResponse> {
  return {
    queryKey: documentKeys.detail(workspaceId, documentId),
    queryFn: ({ signal }) =>
      api<DocumentResponse>(
        `/workspace/${toValue(workspaceId)}/document/${toValue(documentId)}`,
        {
          method: 'GET',
          signal,
        },
      ),
  };
}

export function useGetDocument(
  documentId: MaybeRefOrGetter<string>,
  options: QueryOptionOverrides<DocumentResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<DocumentResponse>({
    ...documentDetailQueryOptions($api, workspaceId, documentId),
    enabled: () => !!toValue(workspaceId) && !!toValue(documentId),
    // Newer text shows up when the user returns to the tab.
    refetchOnWindowFocus: 'always',
    ...options,
  });
}

/** Returns a function that warms the cache with a document's detail. */
export function usePrefetchDocument() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const prefetchRecord = usePrefetchRecord();
  return (documentId: string) => {
    if (!workspaceId.value) return;
    prefetchRecord(
      documentId,
      documentDetailQueryOptions($api, workspaceId, documentId),
    );
  };
}

export function useCreateDocument() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<DocumentResponse, unknown, CreateDocumentRequest>({
    mutationFn: (body) =>
      $api<DocumentResponse>(`/workspace/${toValue(workspaceId)}/document`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: documentKeys.all(workspaceId),
      });
      queryClient.invalidateQueries({ queryKey: folderKeys.all(workspaceId) });
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('document.toast.createFailed')));
    },
  });
}

interface UpdateDocumentVariables extends UpdateDocumentRequest {
  documentId: string;
}

/**
 * Move and rename. No success toast here: callers that represent a deliberate
 * action pass their own `onSuccess` to `mutate()` to surface one.
 */
export function useUpdateDocument() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<DocumentResponse, unknown, UpdateDocumentVariables>({
    mutationFn: ({ documentId, ...body }) =>
      $api<DocumentResponse>(
        `/workspace/${toValue(workspaceId)}/document/${documentId}`,
        {
          method: 'PATCH',
          body,
        },
      ),
    onSuccess: (response) => {
      queryClient.invalidateQueries({
        queryKey: documentKeys.list(workspaceId),
      });
      queryClient.invalidateQueries({ queryKey: folderKeys.all(workspaceId) });
      queryClient.setQueryData(
        documentKeys.detail(workspaceId, response.document.id),
        response,
      );
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('document.toast.saveFailed')));
    },
  });
}

interface AutosaveDocumentVariables {
  /** The workspace the document belongs to, fixed when the save is queued. */
  workspaceId: string;
  documentId: string;
  content: string;
  expectedContentVersion?: number;
}

/** Writes a text and its version into the detail cache, so a reopened document starts from them. */
export function useCacheDocumentContent() {
  const queryClient = useQueryClient();
  return (
    workspaceId: string,
    documentId: string,
    content: string,
    contentVersion: number | undefined,
  ) =>
    queryClient.setQueryData<DocumentResponse>(
      documentKeys.detail(workspaceId, documentId),
      (previous) =>
        previous
          ? { document: { ...previous.document, content, contentVersion } }
          : previous,
    );
}

/**
 * Saves the content of the open document. Unlike `useUpdateDocument` it
 * refetches no folder or list, and writes the sent content into the detail
 * cache at once, so reopening the document during a save shows the latest
 * edits. Failures are retried and reported by `useAutosave`, not toasted here.
 */
export function useAutosaveDocument(documentId: MaybeRef<string>) {
  const { $api } = useNuxtApp();
  const queryClient = useQueryClient();
  const cacheContent = useCacheDocumentContent();
  return useMutation<DocumentResponse, unknown, AutosaveDocumentVariables>({
    ...autosaveMutationOptions(
      'document',
      documentId,
      ({ workspaceId, documentId }: AutosaveDocumentVariables) =>
        documentKeys.detail(workspaceId, documentId),
      ({ workspaceId, documentId, content }) => {
        queryClient.setQueryData<DocumentResponse>(
          documentKeys.detail(workspaceId, documentId),
          (previous) =>
            previous
              ? { document: { ...previous.document, content } }
              : previous,
        );
      },
    ),
    mutationFn: ({
      workspaceId,
      documentId,
      content,
      expectedContentVersion,
    }) =>
      $api<DocumentResponse>(
        `/workspace/${workspaceId}/document/${documentId}`,
        {
          method: 'PATCH',
          body: { content, expectedContentVersion },
        },
      ),
    onSuccess: async ({ document }, { workspaceId, documentId }) => {
      // A read still under way may hold the text from before this save.
      await queryClient.cancelQueries({
        queryKey: documentKeys.detail(workspaceId, documentId),
      });
      cacheContent(
        workspaceId,
        documentId,
        document.content,
        document.contentVersion,
      );
    },
  });
}

/** Makes the next visit read the document from the server, not from unsaved text in the cache. */
export function useRemoveCachedDocument() {
  const queryClient = useQueryClient();
  return (workspaceId: string, documentId: string) =>
    queryClient.removeQueries({
      queryKey: documentKeys.detail(workspaceId, documentId),
      exact: true,
    });
}

export function useDeleteDocument() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (documentId) =>
      $api<void>(`/workspace/${toValue(workspaceId)}/document/${documentId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: documentKeys.all(workspaceId),
      });
      queryClient.invalidateQueries({ queryKey: folderKeys.all(workspaceId) });
      toast.success(t('document.toast.deleted'));
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('document.toast.deleteFailed')));
    },
  });
}

interface ExportDocumentVariables {
  format: DocumentExportFormat;
}

/**
 * Downloads the document as Markdown/Text/PDF/Word, same mechanics as
 * `useExportDataset`: fetch through the authenticated API client as a blob
 * (not `window.open`), name it from Content-Disposition when present, then
 * save it via a temporary object URL.
 */
export function useExportDocument(
  documentId: MaybeRefOrGetter<string>,
  documentTitle: MaybeRefOrGetter<string>,
) {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  return useMutation<void, unknown, ExportDocumentVariables>({
    mutationFn: async ({ format }) => {
      const response = await $api.raw<Blob>(
        `/workspace/${toValue(workspaceId)}/document/${toValue(documentId)}/export`,
        {
          method: 'GET',
          query: { format },
          responseType: 'blob',
        },
      );
      if (!response._data) {
        throw new Error('Empty export response');
      }
      const filename =
        filenameFromContentDisposition(
          response.headers.get('content-disposition'),
        ) ?? buildExportFilename(toValue(documentTitle), format);
      downloadBlob(response._data, filename);
    },
    onError: () => {
      toast.error(t('document.toast.exportFailed'));
    },
  });
}
