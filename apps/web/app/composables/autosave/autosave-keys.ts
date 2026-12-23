import type { WorkflowDefinition } from '@repo/workflow';
import { defineAutosaveKeys } from '~/composables/autosave/keyed-autosave';
import type { EmailDraftEditableFields } from '~/features/email/types';

export interface WorkflowSettings {
  name: string;
  description: string;
}

/** One entry per autosaving field. The type is the text a reopened form takes over. */
export const autosaveKeys = {
  documentContent: defineAutosaveKeys<string>('document'),
  taskTitle: defineAutosaveKeys<string>('task-title'),
  taskDescription: defineAutosaveKeys<string>('task-description'),
  emailDraft: defineAutosaveKeys<EmailDraftEditableFields>('email-draft'),
  emailCategoryDescription: defineAutosaveKeys<string>('email-category'),
  socialPost: defineAutosaveKeys<string>('social-post'),
  workflowDefinition: defineAutosaveKeys<WorkflowDefinition>(
    'workflow-definition',
  ),
  workflowSettings: defineAutosaveKeys<WorkflowSettings>('workflow-settings'),
};
