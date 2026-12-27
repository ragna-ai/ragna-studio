import type { Notification } from '@repo/database/schema';
import type { NotificationList } from '../services/notification.service';

export interface NotificationDto {
  id: string;
  userId: string;
  type: string;
  data: Notification['data'];
  readAt: Date | null;
  createdAt: Date;
}

export interface NotificationResponse {
  notification: NotificationDto;
}

export interface NotificationListResponse {
  notifications: NotificationDto[];
  count: number;
}

export interface NotificationCountResponse {
  count: number;
}

export interface NotificationDeletedResponse {
  success: true;
}

function toNotificationDto(notification: Notification): NotificationDto {
  return {
    id: notification.id,
    userId: notification.userId,
    type: notification.type,
    data: notification.data,
    readAt: notification.readAt,
    createdAt: notification.createdAt,
  };
}

export function toNotificationResponse(notification: Notification): NotificationResponse {
  return { notification: toNotificationDto(notification) };
}

export function toNotificationListResponse({
  notifications,
  unreadCount,
}: NotificationList): NotificationListResponse {
  return { notifications: notifications.map(toNotificationDto), count: unreadCount };
}

export function toNotificationCountResponse(count: number): NotificationCountResponse {
  return { count };
}

export function toNotificationDeletedResponse(): NotificationDeletedResponse {
  return { success: true };
}
