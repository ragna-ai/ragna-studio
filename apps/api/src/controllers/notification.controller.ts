import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { authMiddleware } from '../middlewares/authMiddleware';
import {
  toNotificationCountResponse,
  toNotificationListResponse,
  toNotificationResponse,
} from '../responses/notification.response';
import {
  countUnreadNotifications,
  deleteAllUserNotifications,
  deleteUserNotification,
  listUserNotifications,
  markAllUserNotificationsRead,
  markUserNotificationRead,
} from '../services/notification.service';
import { validNotificationIdParam, validPaginationQuery } from '../validation';

export const notificationController = new Hono()
  .basePath('/notification')
  .use(authMiddleware)
  /**
   * [GET] /notification
   * Get paginated notifications for the authenticated user
   */
  .get('/', validPaginationQuery, async (c) => {
    const user = c.get('user');
    const query = c.req.valid('query');

    const notificationList = await listUserNotifications({
      userId: user.id,
      page: query.page,
      limit: query.limit,
    });

    return c.json(toNotificationListResponse(notificationList));
  })
  /**
   * [GET] /notification/unread-count
   * Get the unread notification count for the authenticated user
   */
  .get('/unread-count', async (c) => {
    const user = c.get('user');

    const count = await countUnreadNotifications({ userId: user.id });

    return c.json(toNotificationCountResponse(count));
  })
  /**
   * [PATCH] /notification/read-all
   * Mark all notifications as read for the authenticated user
   */
  .patch('/read-all', async (c) => {
    const user = c.get('user');

    const count = await markAllUserNotificationsRead({ userId: user.id });

    return c.json(toNotificationCountResponse(count));
  })
  /**
   * [PATCH] /notification/:id/read
   * Mark a single notification as read
   */
  .patch('/:id/read', validNotificationIdParam, async (c) => {
    const user = c.get('user');
    const param = c.req.valid('param');

    const notification = await markUserNotificationRead({
      notificationId: param.id,
      userId: user.id,
    });

    return c.json(toNotificationResponse(notification));
  })
  /**
   * [DELETE] /notification
   * Delete all notifications for the authenticated user
   */
  .delete('/', async (c) => {
    const user = c.get('user');

    const count = await deleteAllUserNotifications({ userId: user.id });

    return c.json(toNotificationCountResponse(count));
  })
  /**
   * [DELETE] /notification/:id
   * Delete a single notification
   */
  .delete('/:id', validNotificationIdParam, async (c) => {
    const user = c.get('user');
    const param = c.req.valid('param');

    await deleteUserNotification({ notificationId: param.id, userId: user.id });

    return c.body(null, StatusCodes.NO_CONTENT);
  });
