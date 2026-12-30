import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import type {
  GenImage,
  GenImageReference,
  GenImageStatus,
  GenImageWithMedia,
  Media,
  NewGenImage,
  NewGenImageReference,
} from '../schema';
import { genImage, genImageReference } from '../schema';

export type {
  GenImage,
  GenImageAspectRatio,
  GenImageReference,
  GenImageReferenceWithMedia,
  GenImageResolution,
  GenImageStatus,
  GenImageWithMedia,
  NewGenImageReference,
} from '../schema';

export async function createGenImageRecords(records: NewGenImage[]): Promise<GenImage[]> {
  return db.insert(genImage).values(records).returning();
}

/** A batch repeats the same reference set on each gen_images row. */
export async function createGenImageReferences(
  records: NewGenImageReference[],
): Promise<GenImageReference[]> {
  if (records.length === 0) {
    return [];
  }

  return db.insert(genImageReference).values(records).returning();
}

/** No userId filter: the workspace guard gates access. */
export async function getGenImagesByWorkspaceId({
  workspaceId,
  limit,
  offset,
  sort = 'desc',
}: {
  workspaceId: string;
  limit: number;
  offset: number;
  sort?: 'asc' | 'desc';
}): Promise<GenImageWithMedia[]> {
  return db.query.genImage.findMany({
    where: { workspaceId },
    orderBy: (t, { asc, desc }) => (sort === 'asc' ? asc(t.createdAt) : desc(t.createdAt)),
    limit,
    offset,
    with: {
      media: true,
      references: { with: { media: true }, orderBy: (t, { asc }) => asc(t.sortOrder) },
    },
  });
}

export async function getGenImageCountByWorkspaceId({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<number> {
  return db.$count(genImage, eq(genImage.workspaceId, workspaceId));
}

export interface GenImageWithOutputMedia extends GenImage {
  media: Media | null;
}

/** Scoped by userId, so compare the result length to the requested ids. */
export async function getGenImagesByIds({
  ids,
  userId,
}: {
  ids: string[];
  userId: string;
}): Promise<GenImageWithOutputMedia[]> {
  if (ids.length === 0) {
    return [];
  }

  return db.query.genImage.findMany({
    where: { id: { in: ids }, userId },
    with: { media: true },
  });
}

/** Rejects an id from another workspace. */
export async function getGenImageByIdAndWorkspaceId({
  id,
  workspaceId,
}: {
  id: string;
  workspaceId: string;
}): Promise<GenImageWithMedia | null> {
  const found = await db.query.genImage.findFirst({
    where: { id, workspaceId },
    with: {
      media: true,
      references: { with: { media: true }, orderBy: (t, { asc }) => asc(t.sortOrder) },
    },
  });

  return found ?? null;
}

/** No scoping: callers only pass ids from trusted sources. */
export async function getGenImageRowsByIds({
  ids,
}: {
  ids: string[];
}): Promise<GenImageWithMedia[]> {
  if (ids.length === 0) {
    return [];
  }

  return db.query.genImage.findMany({
    where: { id: { in: ids } },
    with: {
      media: true,
      references: { with: { media: true }, orderBy: (t, { asc }) => asc(t.sortOrder) },
    },
  });
}

// A failed watermark attempt flips visibleWatermark back on completion.
type UpdateGenImageFields = Partial<Pick<NewGenImage, 'mediaId' | 'error' | 'visibleWatermark'>>;

export async function updateGenImageStatus({
  id,
  status,
  ...fields
}: { id: string; status: GenImageStatus } & UpdateGenImageFields): Promise<GenImage> {
  const [updated] = await db
    .update(genImage)
    .set({ status, ...fields })
    .where(eq(genImage.id, id))
    .returning();

  if (!updated) {
    throw new Error('Failed to update gen image status');
  }

  return updated;
}

/** For batch-wide transitions: the provider call is all-or-nothing. */
export async function updateGenImageStatusByIds({
  ids,
  status,
  error,
}: {
  ids: string[];
  status: GenImageStatus;
  error?: string | null;
}): Promise<GenImage[]> {
  if (ids.length === 0) {
    return [];
  }

  return db.update(genImage).set({ status, error }).where(inArray(genImage.id, ids)).returning();
}

/** Read before deleting: the delete cascades the reference rows away. */
export async function getGenImageReferenceMediaIds({
  genImageId,
}: {
  genImageId: string;
}): Promise<string[]> {
  const rows = await db.query.genImageReference.findMany({
    where: { genImageId },
    columns: { mediaId: true },
  });

  return rows.map((row) => row.mediaId);
}

/** Reference rows cascade, so read their media ids first. */
export async function deleteGenImageByIdAndWorkspaceId({
  id,
  workspaceId,
}: {
  id: string;
  workspaceId: string;
}): Promise<GenImage | null> {
  const [deleted] = await db
    .delete(genImage)
    .where(and(eq(genImage.id, id), eq(genImage.workspaceId, workspaceId)))
    .returning();

  return deleted ?? null;
}
