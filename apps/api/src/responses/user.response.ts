import type { User } from '@repo/database/schema';
import type { AuthEnv } from '../middlewares/authMiddleware';

// @repo/auth exports the base better-auth type, which drops the plugin and additional fields it loads.
type SessionUser = AuthEnv['Variables']['user'] & Partial<Pick<User, 'role' | 'locale'>>;

export interface UserProfileDto {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: SessionUser['image'];
  createdAt: Date;
  updatedAt: Date;
  role: SessionUser['role'];
  locale: SessionUser['locale'];
}

export interface UserProfileResponse {
  user: UserProfileDto;
}

function toUserProfileDto(user: SessionUser): UserProfileDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    image: user.image,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    role: user.role,
    locale: user.locale,
  };
}

export function toUserProfileResponse(user: SessionUser): UserProfileResponse {
  return { user: toUserProfileDto(user) };
}
