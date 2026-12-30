import { boolean, index, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { primaryIdColumn, timestamps } from './common.schema';
import type { Media } from './media.schema';
import { media } from './media.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

export type GenImageStatus = 'pending' | 'processing' | 'completed' | 'failed';
/** Local unions: importing from @repo/ai would cycle. */
export type GenImageAspectRatio = '1:1' | '4:3' | '16:9';
export type GenImageResolution = '1K' | '2K';

export const genImage = pgTable(
  'gen_images',
  {
    id: primaryIdColumn,
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    status: text('status').notNull().$type<GenImageStatus>().default('pending'),
    // No onDelete: the DB refuses to delete referenced media.
    mediaId: text('media_id').references(() => media.id),
    // Cleared on retry.
    error: text('error'),
    prompt: text('prompt').notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    aspectRatio: text('aspect_ratio').$type<GenImageAspectRatio>(),
    resolution: text('resolution').$type<GenImageResolution>(),
    seed: integer('seed'),
    negativePrompt: text('negative_prompt'),
    // EU AI Act Art. 50(4): whether the "AI generated" badge was burned in.
    visibleWatermark: boolean('visible_watermark').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index('genImage_userId_idx').on(table.userId),
    index('genImage_workspaceId_idx').on(table.workspaceId),
    index('genImage_mediaId_idx').on(table.mediaId),
  ],
);

export type GenImage = typeof genImage.$inferSelect;
export type NewGenImage = typeof genImage.$inferInsert;

export type GenImageReferenceOrigin = 'upload' | 'genImage';

/** A real FK, so media refcounting can see these links. */
export const genImageReference = pgTable(
  'gen_image_reference',
  {
    id: primaryIdColumn,
    genImageId: text('gen_image_id')
      .notNull()
      .references(() => genImage.id, { onDelete: 'cascade' }),
    mediaId: text('media_id')
      .notNull()
      .references(() => media.id),
    origin: text('origin').notNull().$type<GenImageReferenceOrigin>(),
    // 0-based; order matters to the image providers.
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    index('genImageReference_genImageId_idx').on(table.genImageId),
    index('genImageReference_mediaId_idx').on(table.mediaId),
  ],
);

export type GenImageReference = typeof genImageReference.$inferSelect;
export type NewGenImageReference = typeof genImageReference.$inferInsert;

export type GenImageReferenceWithMedia = GenImageReference & { media: Media };
export type GenImageWithMedia = GenImage & {
  /** No media yet for a pending, processing or failed row. */
  media: Media | null;
  references: GenImageReferenceWithMedia[];
};
