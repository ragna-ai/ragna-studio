import { type AnyPgColumn, boolean, index, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { primaryIdColumn, timestamps } from './common.schema';
import type { Media } from './media.schema';
import { media } from './media.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

export type GenVideoStatus = 'pending' | 'processing' | 'completed' | 'failed';
/** '16:9' and '9:16' are Veo's, the rest BFL's. */
export type GenVideoAspectRatio = '21:9' | '2:1' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16' | 'auto';
export type GenVideoResolution = '720p' | '1080p';
export type GenVideoFrameOrigin = 'upload' | 'genImage';

export const genVideo = pgTable(
  'gen_videos',
  {
    id: primaryIdColumn,
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    status: text('status').notNull().$type<GenVideoStatus>().default('pending'),
    // No onDelete: the DB refuses to delete referenced media.
    mediaId: text('media_id').references(() => media.id),
    // Cleared on retry.
    error: text('error'),
    prompt: text('prompt').notNull(),
    negativePrompt: text('negative_prompt'),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    aspectRatio: text('aspect_ratio').$type<GenVideoAspectRatio>(),
    resolution: text('resolution').$type<GenVideoResolution>(),
    // Seconds.
    duration: integer('duration'),
    generateAudio: boolean('generate_audio').notNull().default(true),
    seed: integer('seed'),
    // EU AI Act Art. 50(4): whether the "AI generated" badge was burned in.
    visibleWatermark: boolean('visible_watermark').notNull().default(false),
    frameOrigin: text('frame_origin').$type<GenVideoFrameOrigin>(),
    // Set together with frameOrigin.
    frameMediaId: text('frame_media_id').references(() => media.id),
    // An enhance is a separate row pointing back via parentGenVideoId, never an in-place upgrade.
    isDraft: boolean('is_draft').notNull().default(false),
    // Used instead of BFL's time-limited draftCache URL.
    draftCacheKey: text('draft_cache_key'),
    // The return type breaks the circular type reference.
    parentGenVideoId: text('parent_gen_video_id').references((): AnyPgColumn => genVideo.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    index('genVideo_userId_idx').on(table.userId),
    index('genVideo_workspaceId_idx').on(table.workspaceId),
    index('genVideo_mediaId_idx').on(table.mediaId),
    index('genVideo_frameMediaId_idx').on(table.frameMediaId),
    index('genVideo_parentGenVideoId_idx').on(table.parentGenVideoId),
  ],
);

export type GenVideo = typeof genVideo.$inferSelect;
export type NewGenVideo = typeof genVideo.$inferInsert;

export type GenVideoWithMedia = GenVideo & { media: Media | null; frameMedia: Media | null };
