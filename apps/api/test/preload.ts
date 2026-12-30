// The injected copy of @repo/testing resolves `@repo/queue` to another path, so register again here.
import { acquireTestSuiteLock, mailProviderModuleMock, queueModuleMock } from '@repo/testing';
import { mock } from 'bun:test';
import { emailQueueModuleMock } from './email/support/email-queue.mock';

mock.module('@repo/queue', () => queueModuleMock);

// Must be mocked before any test imports `app`. The queue mock here must register last.
mock.module('@repo/mail/provider', () => mailProviderModuleMock);
mock.module('@repo/queue', () => emailQueueModuleMock);

await acquireTestSuiteLock();
