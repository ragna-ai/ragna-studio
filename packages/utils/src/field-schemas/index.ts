import * as z from 'zod';

export const USER_NAME_MAX_LENGTH = 100;
export const ORGANIZATION_NAME_MAX_LENGTH = 100;
export const AGENT_MEMORY_MAX_LENGTH = 30_000;
export const TASK_DESCRIPTION_MAX_LENGTH = 1_000_000;
export const DOCUMENT_CONTENT_MAX_LENGTH = 1_000_000;
export const AGENT_DESCRIPTION_MAX_LENGTH = 1_000;
export const WORKFLOW_DESCRIPTION_MAX_LENGTH = 1_000;
export const WORKFLOW_RUN_INPUT_MAX_LENGTH = 30_000;
export const EMAIL_SUBJECT_MAX_LENGTH = 1_000;
export const SOCIAL_POST_ALT_TEXT_MAX_LENGTH = 4_086;

export const userNameSchema = z.string().trim().min(1).max(USER_NAME_MAX_LENGTH);
export const organizationNameSchema = z.string().trim().min(1).max(ORGANIZATION_NAME_MAX_LENGTH);

export interface TextEditLengths {
  currentLength: number;
  resultLength: number;
  maxLength: number;
}

/** An edit may not leave a text over its limit, unless it makes an already longer text shorter. */
export function isEditWithinMaxLength({
  currentLength,
  resultLength,
  maxLength,
}: TextEditLengths): boolean {
  return resultLength <= maxLength || resultLength < currentLength;
}
