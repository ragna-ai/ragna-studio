import { updateUser } from '@repo/database';
import type { IUpdateUser } from '@repo/database';
import type { User } from '@repo/database/schema';
import { logError } from '@repo/logger';
import { tryCatch } from '@repo/utils';
import { InternalServerErrorException } from '../exceptions';

export async function updateUserProfile({
  userId,
  name,
  locale,
}: {
  userId: string;
  name: IUpdateUser['name'];
  locale: IUpdateUser['locale'];
}): Promise<User> {
  const { error, data: user } = await tryCatch(() => updateUser({ id: userId, name, locale }));

  if (error !== null || !user) {
    logError('Update User Profile', error);
    throw new InternalServerErrorException('Failed to update user profile');
  }

  return user;
}
