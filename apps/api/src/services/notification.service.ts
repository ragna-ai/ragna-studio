import {
  deleteAllNotifications,
  deleteNotification,
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@repo/database';
import type { Notification } from '@repo/database/schema';
import { logger } from '@repo/logger';
import { tryCatch } from '@repo/utils';
import { InternalServerErrorException, NotFoundException } from '../exceptions';

export interface NotificationList {
  notifications: Notification[];
  unreadCount: number;
}

export async function listUserNotifications({
  userId,
  page,
  limit,
}: {
  userId: string;
  page?: number;
  limit?: number;
}): Promise<NotificationList> {
  // Calculate offset for pagination ((page number - 1) * page size)
  const offset = page && limit ? (page - 1) * limit : undefined;

  // Get unread count and fail gracefully
  const { data: unreadCount } = await tryCatch(() => getUnreadNotificationCount({ userId }));

  const { error, data: notifications } = await tryCatch(() =>
    listNotifications({ userId, limit, offset }),
  );

  if (error !== null || !notifications) {
    logger.error('Failed to get notifications for user', error);
    throw new InternalServerErrorException('Failed to get notifications for user');
  }

  return { notifications, unreadCount: unreadCount || 0 };
}

export async function countUnreadNotifications({ userId }: { userId: string }): Promise<number> {
  const { error, data: count } = await tryCatch(() => getUnreadNotificationCount({ userId }));

  if (error !== null || count === null) {
    logger.error('Failed to get unread notification count', error);
    throw new InternalServerErrorException('Failed to get unread notification count');
  }

  return count;
}

export async function markAllUserNotificationsRead({
  userId,
}: {
  userId: string;
}): Promise<number> {
  const { error, data: count } = await tryCatch(() => markAllNotificationsRead({ userId }));

  if (error !== null || count === null) {
    logger.error('Failed to mark all notifications as read', error);
    throw new InternalServerErrorException('Failed to mark all notifications as read');
  }

  return count;
}

export async function markUserNotificationRead({
  notificationId,
  userId,
}: {
  notificationId: string;
  userId: string;
}): Promise<Notification> {
  const { error, data: notification } = await tryCatch(() =>
    markNotificationRead({ id: notificationId, userId }),
  );

  if (error !== null) {
    logger.error('Failed to mark notification as read', error);
    throw new InternalServerErrorException('Failed to mark notification as read');
  }

  if (!notification) {
    throw new NotFoundException('Notification not found');
  }

  return notification;
}

export async function deleteAllUserNotifications({ userId }: { userId: string }): Promise<number> {
  const { error, data: count } = await tryCatch(() => deleteAllNotifications({ userId }));

  if (error !== null || count === null) {
    logger.error('Failed to delete all notifications', error);
    throw new InternalServerErrorException('Failed to delete all notifications');
  }

  return count;
}

export async function deleteUserNotification({
  notificationId,
  userId,
}: {
  notificationId: string;
  userId: string;
}): Promise<void> {
  const { error, data: deleted } = await tryCatch(() =>
    deleteNotification({ id: notificationId, userId }),
  );

  if (error !== null) {
    logger.error('Failed to delete notification', error);
    throw new InternalServerErrorException('Failed to delete notification');
  }

  if (!deleted) {
    throw new NotFoundException('Notification not found');
  }
}
