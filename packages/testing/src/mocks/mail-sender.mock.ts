// Registered by apps/worker/test/preload.ts, not on import.
import * as mailPackage from '@repo/mail';
import { mock } from 'bun:test';

type SendEmailParams = Parameters<typeof mailPackage.sendEmail>[0];

function defaultSendEmailImpl(_params: SendEmailParams): Promise<void> {
  return Promise.resolve();
}

export const sendEmailMock = mock(defaultSendEmailImpl);

export function resetMailSenderMock(): void {
  sendEmailMock.mockReset();
  sendEmailMock.mockImplementation(defaultSendEmailImpl);
}

export const mailModuleMock: Record<string, unknown> = {
  ...mailPackage,
  sendEmail: sendEmailMock,
};
