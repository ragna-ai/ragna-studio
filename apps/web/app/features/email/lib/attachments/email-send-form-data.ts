import type { SendEmailDraftVariables } from '~/features/email/types';

function appendRepeated(
  formData: FormData,
  key: string,
  values: string[] | undefined,
): void {
  for (const value of values ?? []) {
    formData.append(key, value);
  }
}

export function buildSendDraftFormData(
  input: Omit<SendEmailDraftVariables, 'draftId'>,
): FormData {
  const formData = new FormData();
  appendRepeated(formData, 'to', input.to);
  appendRepeated(formData, 'cc', input.cc);
  appendRepeated(formData, 'bcc', input.bcc);
  formData.append('subject', input.subject);
  formData.append('html', input.html);
  formData.append('text', input.text);
  appendRepeated(formData, 'mediaId', input.mediaIds);
  for (const file of input.files ?? []) {
    formData.append('files', file);
  }
  if (input.content !== undefined) formData.append('content', input.content);
  return formData;
}
