import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';
import type { NotificationData, NotificationType } from '../constants';
import { notificationDataSchemas } from '../constants';

/** Generic so `type` and `data` are checked as a pair. */
export interface NotifyUserJobData<T extends NotificationType = NotificationType> {
  userId: string;
  type: T;
  data: NotificationData<T>;
}

const notifyUserEnvelopeSchema = z.object({
  userId: primaryIdSchema,
  // z.enum needs a non-empty tuple; Object.keys only yields string[].
  type: z.enum(Object.keys(notificationDataSchemas) as [NotificationType, ...NotificationType[]]),
  data: z.unknown(),
});

export const NOTIFY_USER_JOB = 'notify-user-job';

export function parseNotifyUserJob(input: unknown): NotifyUserJobData {
  const { userId, type, data } = notifyUserEnvelopeSchema.parse(input);
  return { userId, type, data: notificationDataSchemas[type].parse(data) };
}
