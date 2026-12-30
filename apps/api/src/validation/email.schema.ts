import { isMailIntegrationId, type MailIntegrationId } from '@repo/mail/provider';
import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { EMAIL_SUBJECT_MAX_LENGTH } from '@repo/utils/field-schemas';
import { myzValidator } from '../utils/validator-wrapper';

// 3 or 6 digit hex color.
const hexColor = z
  .string()
  .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'color must be a hex string, e.g. #4287f5');

const EMAIL_BODY_MAX_LENGTH = 1_000_000;

export const validConnectEmailAccountBody = myzValidator(
  'json',
  z.object({
    integrationId: z.custom<MailIntegrationId>(
      (value) => typeof value === 'string' && isMailIntegrationId(value),
      'integrationId must be a mail integration',
    ),
    connectionId: primaryIdSchema,
  }),
);

export const validUpdateEmailAccountSettingsBody = myzValidator(
  'json',
  z.object({
    defaultAgentId: primaryIdSchema.nullish(),
  }),
);

export const validEmailCategoryIdParam = myzValidator(
  'param',
  z.object({
    categoryId: primaryIdSchema,
  }),
);

export const validCreateEmailCategoryBody = myzValidator(
  'json',
  z.object({
    name: z.string().min(1).max(100),
    // Fed to the classifier prompt as-is.
    description: z.string().max(2_000).optional(),
    color: hexColor,
    autoDraft: z.boolean().optional(),
  }),
);

export const validUpdateEmailCategoryBody = myzValidator(
  'json',
  z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(2_000).optional(),
    color: hexColor.optional(),
    autoDraft: z.boolean().optional(),
  }),
);

export const validAutoDraftSenderIdParam = myzValidator(
  'param',
  z.object({
    senderId: primaryIdSchema,
  }),
);

export const validCreateAutoDraftSenderBody = myzValidator(
  'json',
  z.object({
    senderEmail: z.email(),
  }),
);

export const validEmailThreadIdParam = myzValidator(
  'param',
  z.object({
    threadId: primaryIdSchema,
  }),
);

export const validEmailMessageIdParam = myzValidator(
  'param',
  z.object({
    messageId: primaryIdSchema,
  }),
);

/** Attachment ids are opaque provider strings, not uuidv7. */
export const validEmailAttachmentParams = myzValidator(
  'param',
  z.object({
    messageId: primaryIdSchema,
    partId: z.string().min(1),
  }),
);

const emailFolderEnum = z.enum(['inbox', 'archived', 'trashed', 'starred', 'sent']);

export const validEmailThreadListQuery = myzValidator(
  'query',
  z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(25),
    categoryId: primaryIdSchema.optional(),
    // Gmail label id or Outlook category name.
    labelId: z.string().min(1).optional(),
    folder: emailFolderEnum.optional(),
    // Not coerce.boolean(): `Boolean("false")` is true.
    unreadOnly: z.stringbool().optional(),
    starredOnly: z.stringbool().optional(),
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
  }),
);

export const validEmailSearchQuery = myzValidator(
  'query',
  z.object({
    q: z.string().min(1),
    pageToken: z.string().optional(),
  }),
);

export const validArchiveActionBody = myzValidator(
  'json',
  z.object({
    archived: z.boolean(),
  }),
);

export const validTrashActionBody = myzValidator(
  'json',
  z.object({
    trashed: z.boolean(),
  }),
);

/** Keeps the provider calls within one synchronous request. */
export const validBulkTrashThreadsBody = myzValidator(
  'json',
  z.object({
    threadIds: z.array(primaryIdSchema).min(1).max(50),
  }),
);

export const validStarActionBody = myzValidator(
  'json',
  z.object({
    starred: z.boolean(),
  }),
);

export const validReadActionBody = myzValidator(
  'json',
  z.object({
    read: z.boolean(),
  }),
);

export const validEmailDraftIdParam = myzValidator(
  'param',
  z.object({
    draftId: primaryIdSchema,
  }),
);

/** Without threadId: the Drafts folder. */
export const validEmailDraftListQuery = myzValidator(
  'query',
  z.object({
    threadId: primaryIdSchema.optional(),
  }),
);

const emailParticipantSchema = z.object({
  name: z.string().nullable(),
  email: z.email(),
});

/** The service validates the kind-specific combination. */
export const validCreateEmailDraftBody = myzValidator(
  'json',
  z.object({
    kind: z.enum(['new', 'reply', 'forward']),
    threadId: primaryIdSchema.optional(),
    replyToMessageId: primaryIdSchema.optional(),
    replyAll: z.boolean().optional(),
  }),
);

/** `strictObject` rejects creation-only fields with a 422. */
export const validUpdateEmailDraftBody = myzValidator(
  'json',
  z.strictObject({
    to: z.array(emailParticipantSchema).optional(),
    cc: z.array(emailParticipantSchema).optional(),
    bcc: z.array(emailParticipantSchema).optional(),
    subject: z.string().max(EMAIL_SUBJECT_MAX_LENGTH).nullable().optional(),
    content: z.string().max(EMAIL_BODY_MAX_LENGTH).optional(),
    // Omit to keep the stored value.
    text: z.string().max(EMAIL_BODY_MAX_LENGTH).optional(),
    // The client repeats all removed ids with every save.
    removedAttachmentIds: z.array(z.string()).optional(),
    // Ignored for one release, so tabs open during an upgrade can still save.
    attachments: z.unknown().optional(),
    // Pushes to the mailbox now; never persisted.
    flush: z.boolean().optional(),
  }),
);

/** agentId overrides the account default for this run. */
export const validTriggerEmailDraftBody = myzValidator(
  'json',
  z.object({
    threadId: primaryIdSchema,
    replyToMessageId: primaryIdSchema,
    agentId: primaryIdSchema.optional(),
  }),
);

// Hono's form validator gives a bare value for one field and an array for repeats, so normalise below.

// Absent becomes [], non-strings are dropped.
const repeatedStringField = z.preprocess((value) => {
  const values = value === undefined ? [] : Array.isArray(value) ? value : [value];
  return values.filter((entry): entry is string => typeof entry === 'string');
}, z.array(z.string()));

// A non-File entry fails validation.
const repeatedFileField = z.preprocess(
  (value) => {
    return value === undefined ? [] : Array.isArray(value) ? value : [value];
  },
  z.array(z.instanceof(File)),
);

const repeatedEmailField = repeatedStringField.pipe(z.array(z.email()));

// Non-strings and '' become undefined.
function emptyToUndefined(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  return value;
}

const optionalFormString = z.preprocess(emptyToUndefined, z.string().optional());

const optionalFormContent = z.preprocess(
  emptyToUndefined,
  z.string().max(EMAIL_BODY_MAX_LENGTH).optional(),
);

// A missing subject is a 422 like other validation errors.
const subjectField = z.preprocess(
  (value) => (typeof value === 'string' ? value : ''),
  z.string().trim().min(1, 'Subject is required').max(EMAIL_SUBJECT_MAX_LENGTH),
);

const sendEmailBaseSchema = z.object({
  to: repeatedEmailField,
  cc: repeatedEmailField,
  bcc: repeatedEmailField,
  subject: subjectField,
  html: optionalFormString,
  text: optionalFormString,
  mediaId: repeatedStringField,
  files: repeatedFileField,
});

export const validSendEmailBody = myzValidator(
  'form',
  sendEmailBaseSchema.extend({
    threadId: optionalFormString,
    replyToMessageId: optionalFormString,
    draftId: optionalFormString,
  }),
);

export const validSendEmailDraftBody = myzValidator(
  'form',
  sendEmailBaseSchema.extend({
    content: optionalFormContent,
  }),
);
