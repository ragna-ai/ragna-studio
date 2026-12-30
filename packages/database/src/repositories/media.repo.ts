import {
  and,
  asc,
  eq,
  exists,
  getColumns,
  inArray,
  isNull,
  lt,
  ne,
  not,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db } from '../db';
import type {
  ChatAttachment,
  ChatAttachmentWithMedia,
  Media,
  NewChatAttachment,
  NewMedia,
} from '../schema';
import {
  agent,
  chat,
  chatAttachment,
  genImage,
  genImageReference,
  genVideo,
  media,
  socialPostMedia,
  taskAttachment,
} from '../schema';

export type {
  ChatAttachment,
  ChatAttachmentWithMedia,
  Media,
  MediaOrigin,
  MediaTextExtractionStatus,
  NewChatAttachment,
  NewMedia,
} from '../schema';

export async function createMedia(values: NewMedia): Promise<Media> {
  const [created] = await db.insert(media).values(values).returning();

  if (!created) {
    throw new Error('Failed to create media');
  }

  return created;
}

export async function getMediaById({ id }: { id: string }): Promise<Media | null> {
  const found = await db.query.media.findFirst({ where: { id } });

  return found ?? null;
}

export interface MediaTextExtractionResult {
  id: string;
  extractedText: string;
  extractedTextTruncated: boolean;
}

export async function markMediaTextExtractionReady({
  id,
  extractedText,
  extractedTextTruncated,
}: MediaTextExtractionResult): Promise<void> {
  await db
    .update(media)
    .set({ extractedText, extractedTextTruncated, textExtractionStatus: 'ready' })
    .where(eq(media.id, id));
}

export async function markMediaTextExtractionFailed({ id }: { id: string }): Promise<void> {
  await db.update(media).set({ textExtractionStatus: 'failed' }).where(eq(media.id, id));
}

/** One atomic UPDATE. Null when not pending or already claimed. */
export async function claimMediaTextExtraction({ id }: { id: string }): Promise<Media | null> {
  const [claimed] = await db
    .update(media)
    .set({ textExtractionAttempts: sql`${media.textExtractionAttempts} + 1` })
    .where(and(eq(media.id, id), eq(media.textExtractionStatus, 'pending')))
    .returning();

  return claimed ?? null;
}

export async function getMediaIdsPendingTextExtraction({
  createdBefore,
  limit,
}: {
  createdBefore: Date;
  limit: number;
}): Promise<string[]> {
  const rows = await db
    .select({ id: media.id })
    .from(media)
    .where(and(eq(media.textExtractionStatus, 'pending'), lt(media.createdAt, createdBefore)))
    .orderBy(asc(media.createdAt))
    .limit(limit);

  return rows.map((row) => row.id);
}

export async function getMediaInPersonalWorkspace({
  ids,
  userId,
}: {
  ids: string[];
  userId: string;
}): Promise<Media[]> {
  return db.query.media.findMany({
    where: { id: { in: ids }, ownerWorkspace: { personalUserId: userId } },
  });
}

export interface MediaStorageUpdate {
  id: string;
  storageKey: string;
  mimeType: string;
  size: number;
}

/** E.g. after the worker re-encoded the file. */
export async function updateMediaStorage({
  id,
  storageKey,
  mimeType,
  size,
}: MediaStorageUpdate): Promise<void> {
  await db.update(media).set({ storageKey, mimeType, size }).where(eq(media.id, id));
}

export async function deleteMediaByIds({ ids }: { ids: string[] }): Promise<void> {
  if (ids.length === 0) {
    return;
  }

  await db.delete(media).where(inArray(media.id, ids));
}

/** Their storage objects must be removed before the FK cascade wipes the rows. */
export async function getMediaByWorkspaceId({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<Media[]> {
  return db.query.media.findMany({ where: { ownerWorkspaceId: workspaceId } });
}

/** Media referenced only by another user's chat attachment is private to that user. */
function mediaVisibleToUser(userId: string): SQL {
  const chatAttachmentOf = (authorFilter: SQL) =>
    db
      .select({ id: chatAttachment.id })
      .from(chatAttachment)
      .innerJoin(chat, eq(chat.id, chatAttachment.chatId))
      .where(and(eq(chatAttachment.mediaId, media.id), authorFilter));
  const referencedOutsideChats = [
    db
      .select({ id: taskAttachment.id })
      .from(taskAttachment)
      .where(eq(taskAttachment.mediaId, media.id)),
    db.select({ id: genImage.id }).from(genImage).where(eq(genImage.mediaId, media.id)),
    db
      .select({ id: genImageReference.id })
      .from(genImageReference)
      .where(eq(genImageReference.mediaId, media.id)),
    db
      .select({ id: genVideo.id })
      .from(genVideo)
      .where(or(eq(genVideo.mediaId, media.id), eq(genVideo.frameMediaId, media.id))),
    db
      .select({ id: socialPostMedia.id })
      .from(socialPostMedia)
      .where(eq(socialPostMedia.mediaId, media.id)),
  ];

  const hiddenFromUser = and(
    exists(chatAttachmentOf(ne(chat.userId, userId))),
    not(exists(chatAttachmentOf(eq(chat.userId, userId)))),
    ...referencedOutsideChats.map((reference) => not(exists(reference))),
  );
  // and() is typed SQL | undefined, so fail closed.
  const hiddenOrFailClosed = hiddenFromUser ?? sql`true`;

  return sql`not (${hiddenOrFailClosed})`;
}

export type MediaListRow = Omit<Media, 'extractedText'>;

/** Without the extracted text. */
export async function getMediaVisibleToUser({
  workspaceId,
  userId,
}: {
  workspaceId: string;
  userId: string;
}): Promise<MediaListRow[]> {
  const { extractedText: _extractedText, ...columns } = getColumns(media);

  return db
    .select(columns)
    .from(media)
    .where(and(eq(media.ownerWorkspaceId, workspaceId), mediaVisibleToUser(userId)));
}

export async function getMediaVisibleToUserById({
  id,
  userId,
}: {
  id: string;
  userId: string;
}): Promise<Media | null> {
  const [found] = await db
    .select()
    .from(media)
    .where(and(eq(media.id, id), mediaVisibleToUser(userId)))
    .limit(1);

  return found ?? null;
}

/** Only this and selectUnreferencedMedia may know the link-point list: extend exactly these two. */
export async function countMediaReferences({ mediaId }: { mediaId: string }): Promise<number> {
  const [
    chatAttachmentCount,
    taskAttachmentCount,
    genImageCount,
    genImageReferenceCount,
    genVideoCount,
    genVideoFrameCount,
    socialPostMediaCount,
    agentImageCount,
  ] = await Promise.all([
    db.$count(chatAttachment, eq(chatAttachment.mediaId, mediaId)),
    db.$count(taskAttachment, eq(taskAttachment.mediaId, mediaId)),
    db.$count(genImage, eq(genImage.mediaId, mediaId)),
    db.$count(genImageReference, eq(genImageReference.mediaId, mediaId)),
    db.$count(genVideo, eq(genVideo.mediaId, mediaId)),
    db.$count(genVideo, eq(genVideo.frameMediaId, mediaId)),
    db.$count(socialPostMedia, eq(socialPostMedia.mediaId, mediaId)),
    db.$count(agent, eq(agent.imageMediaId, mediaId)),
  ]);

  return (
    chatAttachmentCount +
    taskAttachmentCount +
    genImageCount +
    genImageReferenceCount +
    genVideoCount +
    genVideoFrameCount +
    socialPostMediaCount +
    agentImageCount
  );
}

export type UnreferencedMedia = Pick<Media, 'id' | 'bucket' | 'storageKey'>;

// Only this and countMediaReferences may know the link-point list: extend exactly these two.
function selectUnreferencedMedia(condition: SQL | undefined, limit?: number) {
  const query = db
    .select({ id: media.id, bucket: media.bucket, storageKey: media.storageKey })
    .from(media)
    .leftJoin(chatAttachment, eq(chatAttachment.mediaId, media.id))
    .leftJoin(taskAttachment, eq(taskAttachment.mediaId, media.id))
    .leftJoin(genImage, eq(genImage.mediaId, media.id))
    .leftJoin(genImageReference, eq(genImageReference.mediaId, media.id))
    .leftJoin(genVideo, or(eq(genVideo.mediaId, media.id), eq(genVideo.frameMediaId, media.id)))
    .leftJoin(socialPostMedia, eq(socialPostMedia.mediaId, media.id))
    .leftJoin(agent, eq(agent.imageMediaId, media.id))
    .where(
      and(
        isNull(chatAttachment.id),
        isNull(taskAttachment.id),
        isNull(genImage.id),
        isNull(genImageReference.id),
        isNull(genVideo.id),
        isNull(socialPostMedia.id),
        isNull(agent.id),
        condition,
      ),
    )
    .orderBy(asc(media.createdAt));

  return limit === undefined ? query : query.limit(limit);
}

/** Safety net for races and failed best-effort storage deletes. */
export async function findUnreferencedMediaOlderThan({
  hours,
  limit,
}: {
  hours: number;
  limit: number;
}): Promise<UnreferencedMedia[]> {
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);

  return selectUnreferencedMedia(lt(media.createdAt, cutoff), limit);
}

/** The subset of `ids` nothing references anymore. */
export async function findUnreferencedMediaByIds({
  ids,
}: {
  ids: string[];
}): Promise<UnreferencedMedia[]> {
  if (ids.length === 0) {
    return [];
  }

  return selectUnreferencedMedia(inArray(media.id, ids));
}

export async function createChatAttachment(values: NewChatAttachment): Promise<ChatAttachment> {
  const [created] = await db.insert(chatAttachment).values(values).returning();

  if (!created) {
    throw new Error('Failed to create chat attachment');
  }

  return created;
}

export async function deleteChatAttachmentById({ id }: { id: string }): Promise<void> {
  await db.delete(chatAttachment).where(eq(chatAttachment.id, id));
}

export async function getChatAttachmentsByChatId({
  chatId,
}: {
  chatId: string;
}): Promise<ChatAttachmentWithMedia[]> {
  return db.query.chatAttachment.findMany({
    where: { chatId },
    with: { media: true },
    orderBy: (t, { asc }) => asc(t.createdAt),
  });
}

export async function getChatAttachmentById({
  id,
}: {
  id: string;
}): Promise<ChatAttachmentWithMedia | null> {
  const found = await db.query.chatAttachment.findFirst({
    where: { id },
    with: { media: true },
  });

  return found ?? null;
}
