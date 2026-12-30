// Only the network calls are faked; the pure helpers stay real.
import { mock } from 'bun:test';
import * as storagePackage from '@repo/storage';

type UploadObjectBufferFn = typeof storagePackage.uploadObjectBuffer;
type DownloadObjectBufferFn = typeof storagePackage.downloadObjectBuffer;
type DeleteObjectsFn = typeof storagePackage.deleteObjects;

function defaultUploadObjectBufferImpl(
  params: Parameters<UploadObjectBufferFn>[0],
): ReturnType<UploadObjectBufferFn> {
  return Promise.resolve({ success: true, key: params.key });
}

function defaultDownloadObjectBufferImpl(): ReturnType<DownloadObjectBufferFn> {
  return Promise.resolve({
    buffer: Buffer.from('fake object bytes from storage-provider.mock.ts'),
    contentType: 'application/octet-stream',
  });
}

function defaultDeleteObjectsImpl(
  _bucketName: Parameters<DeleteObjectsFn>[0],
  keys: Parameters<DeleteObjectsFn>[1],
): ReturnType<DeleteObjectsFn> {
  return Promise.resolve({ deleted: keys, errors: [] });
}

export const uploadObjectBufferMock = mock<UploadObjectBufferFn>(defaultUploadObjectBufferImpl);
export const downloadObjectBufferMock = mock<DownloadObjectBufferFn>(
  defaultDownloadObjectBufferImpl,
);
export const deleteObjectsMock = mock<DeleteObjectsFn>(defaultDeleteObjectsImpl);

export function resetStorageProviderMock(): void {
  uploadObjectBufferMock.mockReset();
  uploadObjectBufferMock.mockImplementation(defaultUploadObjectBufferImpl);
  downloadObjectBufferMock.mockReset();
  downloadObjectBufferMock.mockImplementation(defaultDownloadObjectBufferImpl);
  deleteObjectsMock.mockReset();
  deleteObjectsMock.mockImplementation(defaultDeleteObjectsImpl);
}

export const storageModuleMock = {
  ...storagePackage,
  uploadObjectBuffer: uploadObjectBufferMock,
  downloadObjectBuffer: downloadObjectBufferMock,
  deleteObjects: deleteObjectsMock,
};

mock.module('@repo/storage', () => storageModuleMock);
