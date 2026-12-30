// Import before anything that reaches `ai` or `@repo/storage`. Reset between tests, or one-off overrides leak.
import { resetProviderHttpMock } from '../integrations/provider-http.mock';
import { resetVendorHttpMock } from '../vendor-http/vendor-http.mock';
import { resetAiSdkProviderMock } from './ai-sdk-provider.mock';
import { resetMailProviderMock } from '../mail/mail-provider.mock';
import { resetMailSenderMock } from './mail-sender.mock';
import { resetQueueMock } from './queue-provider.mock';
import { resetStorageProviderMock } from './storage-provider.mock';

export * from './ai-sdk-provider.mock';
export * from './mail-sender.mock';
export * from './queue-provider.mock';
export * from './storage-provider.mock';

export function resetProviderMocks(): void {
  resetStorageProviderMock();
  resetQueueMock();
  resetAiSdkProviderMock();
  resetMailSenderMock();
  resetMailProviderMock();
  resetProviderHttpMock();
  resetVendorHttpMock();
}
