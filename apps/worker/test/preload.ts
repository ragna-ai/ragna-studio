// The injected copy of @repo/testing resolves modules to other paths, so re-register here.
import {
  acquireTestSuiteLock,
  aiSdkProviderModuleMocks,
  mailModuleMock,
  mailProviderModuleMock,
  queueModuleMock,
  storageModuleMock,
} from '@repo/testing';
import { mock } from 'bun:test';

mock.module('@repo/queue', () => queueModuleMock);
mock.module('@repo/storage', () => storageModuleMock);
for (const [specifier, moduleMock] of Object.entries(aiSdkProviderModuleMocks)) {
  mock.module(specifier, () => moduleMock);
}
mock.module('@repo/mail', () => mailModuleMock);
mock.module('@repo/mail/provider', () => mailProviderModuleMock);

await acquireTestSuiteLock();
