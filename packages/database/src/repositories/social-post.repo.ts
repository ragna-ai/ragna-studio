import { and, eq, inArray, lt, or } from 'drizzle-orm';
import { db } from '../db';
import type {
  NewSocialPost,
  NewSocialPostMedia,
  SocialPost,
  SocialPostMedia,
  SocialPostStatus,
  SocialPostWithMedia,
} from '../schema';
import { socialPost, socialPostMedia } from '../schema';
import { isOutdatedSave, nextTextVersion } from './text-version';
import type { TextConflict } from './text-version';

export type {
  SocialPost,
  SocialPostMedia,
  SocialPostMediaOrigin,
  SocialPostMediaWithMedia,
  SocialPostSource,
  SocialPostStatus,
  SocialPostWithMedia,
} from '../schema';

export async function createSocialPost(values: NewSocialPost): Promise<SocialPost> {
  const [created] = await db.insert(socialPost).values(values).returning();

  if (!created) {
    throw new Error('Failed to create social post');
  }

  return created;
}

/**
 * Scoped by workspaceId, the access boundary.
 * UserId is kept on the row as authorship metadata only.
 */
export async function getSocialPostById({
  id,
  workspaceId,
}: {
  id: string;
  workspaceId: string;
}): Promise<SocialPostWithMedia | null> {
  const post = await db.query.socialPost.findFirst({
    where: { id, workspaceId },
    with: {
      media: { orderBy: (t, { asc }) => asc(t.sortOrder), with: { media: true } },
      connection: { columns: { id: true, externalEmail: true, displayName: true } },
    },
  });

  return post ?? null;
}

export async function getSocialPostCountByWorkspaceId({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<number> {
  return db.$count(socialPost, eq(socialPost.workspaceId, workspaceId));
}

export async function getAllSocialPostsByWorkspaceId({
  workspaceId,
  limit,
  sort = 'desc',
  offset,
}: {
  workspaceId: string;
  limit?: number;
  sort?: 'asc' | 'desc';
  offset?: number;
}): Promise<SocialPostWithMedia[]> {
  return db.query.socialPost.findMany({
    where: { workspaceId },
    limit,
    offset,
    orderBy: (t, { desc, asc }) => (sort === 'asc' ? asc(t.createdAt) : desc(t.createdAt)),
    with: {
      media: { orderBy: (t, { asc }) => asc(t.sortOrder), with: { media: true } },
      connection: { columns: { id: true, externalEmail: true, displayName: true } },
    },
  });
}

export type SocialPostWriteResult =
  | { status: 'written'; post: SocialPost }
  | { status: 'not-found' }
  | { status: 'conflict'; conflict: TextConflict };

/**
 * Only a draft's content can be edited, whether by the agent tool or the user. With
 * `expectedContentVersion`, content based on another version than the stored one is a `conflict`,
 * and so is every save to a post that is no longer a draft. Without it, the sent content
 * overwrites a draft and any other post is `not-found`.
 */
export async function updateSocialPostContent({
  id,
  workspaceId,
  content,
  expectedContentVersion,
}: {
  id: string;
  workspaceId: string;
  content: string;
  expectedContentVersion?: number;
}): Promise<SocialPostWriteResult> {
  const isTarget = and(eq(socialPost.id, id), eq(socialPost.workspaceId, workspaceId));

  return db.transaction(async (tx): Promise<SocialPostWriteResult> => {
    const [locked] = await tx
      .select({
        content: socialPost.content,
        contentVersion: socialPost.contentVersion,
        status: socialPost.status,
      })
      .from(socialPost)
      .where(isTarget)
      .for('update');
    if (!locked) return { status: 'not-found' };

    const isDraft = locked.status === 'draft';
    if (!isDraft && expectedContentVersion === undefined) return { status: 'not-found' };

    const save = {
      storedText: locked.content,
      storedVersion: locked.contentVersion,
      sentText: content,
    };
    if (!isDraft || isOutdatedSave({ ...save, expectedVersion: expectedContentVersion })) {
      return {
        status: 'conflict',
        conflict: {
          field: 'content',
          text: locked.content,
          version: locked.contentVersion,
          isReplaceable: isDraft,
        },
      };
    }

    const [updated] = await tx
      .update(socialPost)
      .set({ content, contentVersion: nextTextVersion(save) })
      .where(isTarget)
      .returning();

    return updated ? { status: 'written', post: updated } : { status: 'not-found' };
  });
}

export async function deleteSocialPostById({
  id,
  workspaceId,
}: {
  id: string;
  workspaceId: string;
}): Promise<void> {
  await db
    .delete(socialPost)
    .where(and(eq(socialPost.id, id), eq(socialPost.workspaceId, workspaceId)));
}

export interface ClaimSocialPostForPublishingParams {
  id: string;
  workspaceId: string;
  /** A `publishing` post last touched before this is a crashed publish and may be claimed again. */
  staleBefore: Date;
}

/** One conditional update, so only one of several concurrent requests gets the post. */
export async function claimSocialPostForPublishing({
  id,
  workspaceId,
  staleBefore,
}: ClaimSocialPostForPublishingParams): Promise<SocialPost | null> {
  const [claimed] = await db
    .update(socialPost)
    .set({ status: 'publishing' })
    .where(
      and(
        eq(socialPost.id, id),
        eq(socialPost.workspaceId, workspaceId),
        or(
          inArray(socialPost.status, ['draft', 'failed']),
          and(eq(socialPost.status, 'publishing'), lt(socialPost.updatedAt, staleBefore)),
        ),
      ),
    )
    .returning();

  return claimed ?? null;
}

export interface ReleaseSocialPostClaimParams {
  id: string;
  workspaceId: string;
  status: SocialPostStatus;
}

/** Puts the status back when a publish ends without a result. No-op once the post is published or failed. */
export async function releaseSocialPostClaim({
  id,
  workspaceId,
  status,
}: ReleaseSocialPostClaimParams): Promise<void> {
  await db
    .update(socialPost)
    .set({ status })
    .where(
      and(
        eq(socialPost.id, id),
        eq(socialPost.workspaceId, workspaceId),
        eq(socialPost.status, 'publishing'),
      ),
    );
}

export async function markSocialPostPublished({
  id,
  workspaceId,
  connectionId,
  externalId,
  externalUrl,
}: {
  id: string;
  workspaceId: string;
  connectionId: string;
  externalId: string;
  externalUrl: string;
}): Promise<SocialPost | null> {
  const [updated] = await db
    .update(socialPost)
    .set({
      status: 'published',
      connectionId,
      externalId,
      externalUrl,
      publishedAt: new Date(),
      publishError: null,
    })
    .where(and(eq(socialPost.id, id), eq(socialPost.workspaceId, workspaceId)))
    .returning();

  return updated ?? null;
}

export async function markSocialPostFailed({
  id,
  workspaceId,
  publishError,
}: {
  id: string;
  workspaceId: string;
  publishError: string;
}): Promise<SocialPost | null> {
  const [updated] = await db
    .update(socialPost)
    .set({ status: 'failed', publishError })
    .where(and(eq(socialPost.id, id), eq(socialPost.workspaceId, workspaceId)))
    .returning();

  return updated ?? null;
}

// SOCIAL POST MEDIA
//
// None of these take a workspaceId: callers must first load the owning post
// with `getSocialPostById({ id: socialPostId, workspaceId })` to confirm
// ownership, then scope every media operation to that postId. This mirrors
// how the API controller and the agent's social-post.service.ts already have
// to load the post anyway (to check its `draft` status) before touching its
// media.

export async function createSocialPostMediaRecords(
  records: NewSocialPostMedia[],
): Promise<SocialPostMedia[]> {
  if (records.length === 0) {
    return [];
  }

  return db.insert(socialPostMedia).values(records).returning();
}

export async function updateSocialPostMediaAltText({
  id,
  socialPostId,
  altText,
}: {
  id: string;
  socialPostId: string;
  altText: string;
}): Promise<SocialPostMedia | null> {
  const [updated] = await db
    .update(socialPostMedia)
    .set({ altText })
    .where(and(eq(socialPostMedia.id, id), eq(socialPostMedia.socialPostId, socialPostId)))
    .returning();

  return updated ?? null;
}

export async function deleteSocialPostMediaById({
  id,
  socialPostId,
}: {
  id: string;
  socialPostId: string;
}): Promise<void> {
  await db
    .delete(socialPostMedia)
    .where(and(eq(socialPostMedia.id, id), eq(socialPostMedia.socialPostId, socialPostId)));
}

/**
 * Used to replace a draft's whole media set in one go, e.g. when the agent
 * tool revises a draft with a new imageIds list.
 */
export async function deleteSocialPostMediaByPostId({
  socialPostId,
}: {
  socialPostId: string;
}): Promise<void> {
  await db.delete(socialPostMedia).where(eq(socialPostMedia.socialPostId, socialPostId));
}
