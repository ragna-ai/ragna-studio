import { index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { primaryIdColumn, timestamps } from './common.schema';
import type { IntegrationConnection } from './integration.schema';
import { integrationConnection } from './integration.schema';
import type { Media } from './media.schema';
import { media } from './media.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

export type SocialPlatform = 'linkedin';
export type SocialPostStatus = 'draft' | 'publishing' | 'published' | 'failed';
export type SocialPostSource = 'agent' | 'user';
export type SocialPostMediaOrigin = 'upload' | 'genImage';

export const socialPost = pgTable(
  'social_posts',
  {
    id: primaryIdColumn,
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    // The connection that published this post.
    connectionId: text('connection_id').references(() => integrationConnection.id, {
      onDelete: 'set null',
    }),
    platform: text('platform').notNull().$type<SocialPlatform>().default('linkedin'),
    content: text('content').notNull(),
    contentVersion: integer('content_version').notNull().default(1),
    status: text('status').notNull().$type<SocialPostStatus>().default('draft'),
    source: text('source').notNull().$type<SocialPostSource>().default('agent'),
    externalId: text('external_id'),
    externalUrl: text('external_url'),
    publishedAt: timestamp('published_at'),
    // Shown in the UI.
    publishError: text('publish_error'),
    ...timestamps,
  },
  (table) => [
    index('socialPost_userId_idx').on(table.userId),
    index('socialPost_workspaceId_idx').on(table.workspaceId),
    index('socialPost_connectionId_idx').on(table.connectionId),
  ],
);

export type SocialPost = typeof socialPost.$inferSelect;
export type NewSocialPost = typeof socialPost.$inferInsert;

/** Agent-attached images reuse the gen_images media row, without a file copy. */
export const socialPostMedia = pgTable(
  'social_post_media',
  {
    id: primaryIdColumn,
    socialPostId: text('social_post_id')
      .notNull()
      .references(() => socialPost.id, { onDelete: 'cascade' }),
    // No onDelete: the DB refuses to delete referenced media.
    mediaId: text('media_id')
      .notNull()
      .references(() => media.id),
    mimeType: text('mime_type').notNull(),
    // Provenance only; refcount deletion doesn't depend on it.
    origin: text('origin').notNull().$type<SocialPostMediaOrigin>(),
    altText: text('alt_text'),
    // 0-based.
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    index('socialPostMedia_socialPostId_idx').on(table.socialPostId),
    index('socialPostMedia_mediaId_idx').on(table.mediaId),
  ],
);

export type SocialPostMedia = typeof socialPostMedia.$inferSelect;
export type NewSocialPostMedia = typeof socialPostMedia.$inferInsert;

export type SocialPostMediaWithMedia = SocialPostMedia & { media: Media };
export type SocialPostConnectionSummary = Pick<
  IntegrationConnection,
  'id' | 'externalEmail' | 'displayName'
>;
export type SocialPostWithMedia = SocialPost & {
  media: SocialPostMediaWithMedia[];
  connection: SocialPostConnectionSummary | null;
};
