import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import type { GenVideo, GenVideoStatus, GenVideoWithMedia, NewGenVideo } from '../schema';
import { genVideo } from '../schema';

export type {
  GenVideo,
  GenVideoAspectRatio,
  GenVideoFrameOrigin,
  GenVideoResolution,
  GenVideoStatus,
  GenVideoWithMedia,
  NewGenVideo,
} from '../schema';

export async function createGenVideoRecord(record: NewGenVideo): Promise<GenVideo> {
  const [created] = await db.insert(genVideo).values(record).returning();

  if (!created) {
    throw new Error('Failed to create gen video record');
  }

  return created;
}

/** No userId filter: the workspace guard gates access. */
export async function getGenVideosByWorkspaceId({
  workspaceId,
  limit,
  offset,
  sort = 'desc',
}: {
  workspaceId: string;
  limit: number;
  offset: number;
  sort?: 'asc' | 'desc';
}): Promise<GenVideoWithMedia[]> {
  return db.query.genVideo.findMany({
    where: { workspaceId },
    orderBy: (t, { asc, desc }) => (sort === 'asc' ? asc(t.createdAt) : desc(t.createdAt)),
    limit,
    offset,
    with: { media: true, frameMedia: true },
  });
}

export async function getGenVideoCountByWorkspaceId({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<number> {
  return db.$count(genVideo, eq(genVideo.workspaceId, workspaceId));
}

/** No scoping: callers only pass trusted ids. */
export async function getGenVideoById({ id }: { id: string }): Promise<GenVideoWithMedia | null> {
  const found = await db.query.genVideo.findFirst({
    where: { id },
    with: { media: true, frameMedia: true },
  });

  return found ?? null;
}

/** Failed enhances are excluded so they can be retried. */
export async function getEnhanceForGenVideo({
  parentGenVideoId,
}: {
  parentGenVideoId: string;
}): Promise<GenVideo | null> {
  const found = await db.query.genVideo.findFirst({
    where: { parentGenVideoId, status: { ne: 'failed' } },
  });

  return found ?? null;
}

/** Returns the deleted row so its media can be refcounted. */
export async function deleteGenVideoByIdAndWorkspaceId({
  id,
  workspaceId,
}: {
  id: string;
  workspaceId: string;
}): Promise<GenVideo | null> {
  const [deleted] = await db
    .delete(genVideo)
    .where(and(eq(genVideo.id, id), eq(genVideo.workspaceId, workspaceId)))
    .returning();

  return deleted ?? null;
}

// A failed watermark attempt flips visibleWatermark back on completion.
type UpdateGenVideoFields = Partial<
  Pick<NewGenVideo, 'mediaId' | 'error' | 'draftCacheKey' | 'visibleWatermark'>
>;

export async function updateGenVideoStatus({
  id,
  status,
  ...fields
}: { id: string; status: GenVideoStatus } & UpdateGenVideoFields): Promise<GenVideo> {
  const [updated] = await db
    .update(genVideo)
    .set({ status, ...fields })
    .where(eq(genVideo.id, id))
    .returning();

  if (!updated) {
    throw new Error('Failed to update gen video status');
  }

  return updated;
}
