import type { Media, SocialPostMedia } from '@repo/database';
import type { SocialPlatform, SocialPostSource, SocialPostStatus } from '@repo/database/schema';
import { toPublicMediaUrl } from '@repo/storage';
import type {
  ListSocialPostsResult,
  SocialPostAttachment,
  SocialPostConnection,
  SocialPostDetails,
} from '../services/social-post.service';

interface SocialPostMediaDto {
  id: string;
  storageKey: string;
  mimeType: string;
  altText: string | null;
  sortOrder: number;
  imageUrl: string;
}

interface SocialPostConnectionDto {
  id: string;
  externalEmail: string | null;
  displayName: string | null;
}

interface SocialPostDto {
  id: string;
  platform: SocialPlatform;
  content: string;
  contentVersion: number;
  status: SocialPostStatus;
  source: SocialPostSource;
  externalId: string | null;
  externalUrl: string | null;
  publishedAt: Date | null;
  publishError: string | null;
  createdAt: Date;
  updatedAt: Date;
  media: SocialPostMediaDto[];
  connection: SocialPostConnectionDto | null;
}

// The storage key lives on the media row, not on the post's link to it.
function toSocialPostMediaDto(link: SocialPostMedia, media: Media): SocialPostMediaDto {
  return {
    id: link.id,
    storageKey: media.storageKey,
    mimeType: link.mimeType,
    altText: link.altText,
    sortOrder: link.sortOrder,
    imageUrl: toPublicMediaUrl(media.storageKey),
  };
}

function toSocialPostConnectionDto(connection: SocialPostConnection): SocialPostConnectionDto {
  return {
    id: connection.id,
    externalEmail: connection.externalEmail,
    displayName: connection.displayName,
  };
}

function toSocialPostDto({ post, media, connection }: SocialPostDetails): SocialPostDto {
  return {
    id: post.id,
    platform: post.platform,
    content: post.content,
    contentVersion: post.contentVersion,
    status: post.status,
    source: post.source,
    externalId: post.externalId,
    externalUrl: post.externalUrl,
    publishedAt: post.publishedAt,
    publishError: post.publishError,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    media: media.map((item) => toSocialPostMediaDto(item, item.media)),
    connection: connection && toSocialPostConnectionDto(connection),
  };
}

export interface SocialPostResponse {
  post: SocialPostDto;
}

export interface SocialPostListResponse {
  posts: SocialPostDto[];
  meta: ListSocialPostsResult['meta'];
}

export interface SocialPostMediaResponse {
  media: SocialPostMediaDto;
}

export function toSocialPostResponse(details: SocialPostDetails): SocialPostResponse {
  return { post: toSocialPostDto(details) };
}

export function toSocialPostListResponse({
  posts,
  meta,
}: ListSocialPostsResult): SocialPostListResponse {
  return { posts: posts.map(toSocialPostDto), meta: { totalCount: meta.totalCount } };
}

export function toSocialPostMediaResponse({
  link,
  media,
}: SocialPostAttachment): SocialPostMediaResponse {
  return { media: toSocialPostMediaDto(link, media) };
}
