import { jsonb, pgEnum, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { primaryIdColumn, timestamps } from './common.schema';

export interface AiModelCapabilities {
  canGenerateText?: boolean;
  canGenerateImage?: boolean;
  canGenerateVideo?: boolean;
  canGenerateAudio?: boolean;
  /** Absent means unsupported (fail closed). */
  supportsNegativePrompt?: boolean;
  supportsSeed?: boolean;
  supportsReferenceImages?: boolean;
  maxReferenceImages?: number;
}

export interface AiModelMeta {
  [key: string]: unknown;
}

/** A model without pricing, or with an unimplemented `kind`, can't be run (fail closed). */
export type AiModelPricing =
  | {
      kind: 'token';
      nanoUsdPerInputToken: number;
      nanoUsdPerOutputToken: number;
      /** For margin analytics only. Absent means caching isn't modeled. */
      nanoUsdPerCacheReadToken?: number;
      nanoUsdPerCacheWriteToken?: number;
      /** Overrides config.creditMarkupBps. */
      markupBps?: number;
    }
  | { kind: 'image'; nanoUsdPerImage: number }
  | { kind: 'video'; nanoUsdPerSecond: number };

export const aiModelModalities = ['text', 'image', 'video', 'audio'] as const;
export type AiModelModality = (typeof aiModelModalities)[number];

export const aiModelFamilies = [
  'llm',
  'multimodal',
  'vision',
  'audio',
  'video',
  'diffusion',
] as const;
export type AiModelFamily = (typeof aiModelFamilies)[number];

export const aiModelSizes = ['small', 'medium', 'large', 'xlarge'] as const;
export type AiModelSize = (typeof aiModelSizes)[number];

export const pgModalityEnum = pgEnum('modality', aiModelModalities);
export const pgFamilyEnum = pgEnum('family', aiModelFamilies);
export const pgSizeEnum = pgEnum('size', aiModelSizes);

export const aiModel = pgTable(
  'ai_models',
  {
    id: primaryIdColumn,
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    modality: pgModalityEnum().notNull(),
    family: pgFamilyEnum().notNull(),
    size: pgSizeEnum().notNull(),
    displayName: text('display_name').notNull(),
    description: text('description').notNull(),
    capabilities: jsonb('capabilities').default({}).notNull().$type<AiModelCapabilities>(),
    meta: jsonb('meta').default({}).notNull().$type<AiModelMeta>(),
    // Set by hand. Null means "not chargeable".
    pricing: jsonb('pricing').$type<AiModelPricing>(),
    ...timestamps,
  },
  (table) => [uniqueIndex('ai_model_provider_model_idx').on(table.provider, table.model)],
);

export type AiModel = typeof aiModel.$inferSelect;
export type NewAiModel = typeof aiModel.$inferInsert;
