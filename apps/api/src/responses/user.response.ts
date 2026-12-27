import type { User } from '@repo/database/schema';
import type { AuthEnv } from '../middlewares/authMiddleware';

// @repo/auth exports the base better-auth type, which drops the plugin and additional fields it loads.
type SessionUser = AuthEnv['Variables']['user'] &
  Partial<Pick<User, 'role' | 'banned' | 'banReason' | 'banExpires' | 'locale'>>;

export interface UserProfileDto {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: SessionUser['image'];
  createdAt: Date;
  updatedAt: Date;
  role: SessionUser['role'];
  banned: SessionUser['banned'];
  banReason: SessionUser['banReason'];
  banExpires: SessionUser['banExpires'];
  locale: SessionUser['locale'];
}

export interface UpdatedUserProfileDto {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
  role: string | null;
  banned: boolean | null;
  banReason: string | null;
  banExpires: Date | null;
  locale: User['locale'];
  deletedAt: Date | null;
}

export interface UserProfileResponse {
  user: UserProfileDto;
}

export interface UpdatedUserProfileResponse {
  user: UpdatedUserProfileDto;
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
    banned: user.banned,
    banReason: user.banReason,
    banExpires: user.banExpires,
    locale: user.locale,
  };
}

function toUpdatedUserProfileDto(user: User): UpdatedUserProfileDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    image: user.image,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    role: user.role,
    banned: user.banned,
    banReason: user.banReason,
    banExpires: user.banExpires,
    locale: user.locale,
    deletedAt: user.deletedAt,
  };
}

export function toUserProfileResponse(user: SessionUser): UserProfileResponse {
  return { user: toUserProfileDto(user) };
}

export function toUpdatedUserProfileResponse(user: User): UpdatedUserProfileResponse {
  return { user: toUpdatedUserProfileDto(user) };
}
