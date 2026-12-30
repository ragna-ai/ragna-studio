import {
  createVendorClient,
  googleApi,
  VendorApiError,
  type VendorClient,
} from '@repo/integrations/http';
import type { MailProviderOptions } from '../mail-provider';

const GMAIL_API = googleApi({ name: 'Gmail', baseUrl: 'https://gmail.googleapis.com/gmail/v1' });

export function createGmailClient(options: MailProviderOptions): VendorClient {
  return createVendorClient(GMAIL_API, {
    getAccessToken: options.getAccessToken,
    sleep: options.sleep,
  });
}

export function gmailResponseError(detail: string): VendorApiError {
  return new VendorApiError({ vendor: GMAIL_API.name, status: 502, detail });
}
