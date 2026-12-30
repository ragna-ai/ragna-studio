/** The API's total limit, for both Gmail and Outlook. */
export const EMAIL_MAX_TOTAL_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export interface SizedAttachment {
  readonly size: number;
}

export function totalAttachmentBytes(
  attachments: readonly SizedAttachment[],
): number {
  return attachments.reduce((sum, attachment) => sum + attachment.size, 0);
}
