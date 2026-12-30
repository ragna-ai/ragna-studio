import { Hono } from 'hono';
import { authMiddleware } from '../middlewares/authMiddleware';
import { toUserProfileResponse } from '../responses/user.response';
import { updateUserProfile } from '../services/user.service';
import { validUpdateUserProfileBody } from '../validation';

export const userController = new Hono()
  .basePath('/user')
  .use(authMiddleware)
  .get('/profile', (c) => {
    const user = c.get('user');

    return c.json(toUserProfileResponse(user));
  })
  .patch('/profile', validUpdateUserProfileBody, async (c) => {
    const { id: userId } = c.get('user');
    const { name, locale } = c.req.valid('json');

    const user = await updateUserProfile({ userId, name, locale });

    return c.json(toUserProfileResponse(user));
  });
