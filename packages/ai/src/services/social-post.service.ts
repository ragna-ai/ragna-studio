import type { SocialPost, SocialPostMedia } from '@repo/database';
import {
  createSocialPost,
  createSocialPostMediaRecords,
  deleteSocialPostMediaByPostId,
  getGenImagesByIds,
  getSocialPostById,
  updateSocialPostContent,
} from '@repo/database';
import { logger } from '@repo/logger';
import { deleteMediaIfUnreferenced } from '@repo/media';
import { tryCatch } from '@repo/utils';

export type DraftLinkedInPostInput = {
  userId: string;
  text: string;
  draftId?: string;
  workspaceId: string;
  /** Omit to keep the draft's images, pass `[]` to clear them. */
  imageIds?: string[];
};

export type DraftLinkedInPostResult =
  | { id: string; status: SocialPost['status'] }
  | { error: string };

// LinkedIn's limit, enforced here because the workflow tool node skips the tool's Zod schema.
const LINKEDIN_POST_MAX_LENGTH = 3000;

// LinkedIn's multiImage post cap.
const LINKEDIN_MAX_IMAGES = 9;

function validatePostText(text: string): string | null {
  if (text.length < 1) {
    return 'The post content cannot be empty.';
  }
  if (text.length > LINKEDIN_POST_MAX_LENGTH) {
    return `The post content must be at most ${LINKEDIN_POST_MAX_LENGTH} characters (LinkedIn's limit).`;
  }
  return null;
}

/** Pure DB write: publishing needs a token and only happens when the user triggers it. */
export async function draftLinkedInPost({
  userId,
  text,
  draftId,
  imageIds,
  workspaceId,
}: DraftLinkedInPostInput): Promise<DraftLinkedInPostResult> {
  const validationError = validatePostText(text);
  if (validationError) {
    return { error: validationError };
  }

  if (imageIds && imageIds.length > LINKEDIN_MAX_IMAGES) {
    return { error: `A LinkedIn post supports at most ${LINKEDIN_MAX_IMAGES} images.` };
  }

  if (draftId) {
    return reviseDraft({ userId, text, draftId, imageIds, workspaceId });
  }

  const { error, data: created } = await tryCatch(() =>
    createSocialPost({ userId, platform: 'linkedin', content: text, source: 'agent', workspaceId }),
  );

  if (error !== null || !created) {
    logger.error('Failed to create LinkedIn draft', { error });
    return { error: 'Failed to create the LinkedIn draft.' };
  }

  if (imageIds !== undefined) {
    const mediaError = await attachImagesToDraft({
      postId: created.id,
      userId,
      imageIds,
      existingMedia: [],
    });
    if (mediaError) {
      return { error: mediaError };
    }
  }

  return { id: created.id, status: created.status };
}

async function reviseDraft({
  userId,
  text,
  draftId,
  imageIds,
  workspaceId,
}: {
  userId: string;
  text: string;
  draftId: string;
  imageIds?: string[];
  workspaceId: string;
}): Promise<DraftLinkedInPostResult> {
  const { error: findError, data: existing } = await tryCatch(() =>
    getSocialPostById({ id: draftId, workspaceId }),
  );

  if (findError !== null) {
    logger.error('Failed to load LinkedIn draft', { findError });
    return { error: 'Failed to load the existing draft.' };
  }

  if (!existing) {
    return { error: 'Draft not found.' };
  }

  if (existing.status !== 'draft') {
    return { error: `Only drafts can be revised. This post is already ${existing.status}.` };
  }

  // No expected version: a revision replaces the draft's text on purpose.
  const { error: updateError, data: result } = await tryCatch(() =>
    updateSocialPostContent({ id: draftId, workspaceId, content: text }),
  );

  if (updateError !== null || result?.status !== 'written') {
    logger.error('Failed to update LinkedIn draft', { updateError });
    return { error: 'Failed to update the draft.' };
  }

  if (imageIds !== undefined) {
    const mediaError = await attachImagesToDraft({
      postId: draftId,
      userId,
      imageIds,
      existingMedia: existing.media,
    });
    if (mediaError) {
      return { error: mediaError };
    }
  }

  return { id: result.post.id, status: result.post.status };
}

// The reference count decides deletion, not the media origin.
async function refcountDeleteMedia(mediaIds: string[]): Promise<void> {
  await deleteMediaIfUnreferenced({ mediaIds });
}

/** Ownership of every id is checked before anything is written. */
async function attachImagesToDraft({
  postId,
  userId,
  imageIds,
  existingMedia,
}: {
  postId: string;
  userId: string;
  imageIds: string[];
  existingMedia: SocialPostMedia[];
}): Promise<string | null> {
  if (imageIds.length === 0) {
    const { error } = await tryCatch(() => deleteSocialPostMediaByPostId({ socialPostId: postId }));
    if (error !== null) {
      logger.error('Failed to clear LinkedIn draft images', { error });
      return 'Failed to update the draft images.';
    }
    await refcountDeleteMedia(existingMedia.map((item) => item.mediaId));
    return null;
  }

  const { error: imagesError, data: genImages } = await tryCatch(() =>
    getGenImagesByIds({ ids: imageIds, userId }),
  );

  if (imagesError !== null || !genImages) {
    logger.error('Failed to load generated images for LinkedIn draft', { imagesError });
    return 'Failed to load the selected images.';
  }

  if (genImages.length !== imageIds.length) {
    return 'One or more selected images could not be found.';
  }

  // A pending or failed generation has no media yet.
  if (genImages.some((image) => image.media === null)) {
    return 'One or more selected images are still generating.';
  }

  const genImageById = new Map(genImages.map((image) => [image.id, image]));

  const { error: deleteError } = await tryCatch(() =>
    deleteSocialPostMediaByPostId({ socialPostId: postId }),
  );

  if (deleteError !== null) {
    logger.error('Failed to replace LinkedIn draft images', { deleteError });
    return 'Failed to update the draft images.';
  }

  await refcountDeleteMedia(existingMedia.map((item) => item.mediaId));

  const { error: createError } = await tryCatch(() =>
    createSocialPostMediaRecords(
      // Order follows imageIds, not the query result.
      imageIds.map((imageId, index) => {
        const genImage = genImageById.get(imageId);
        if (!genImage || !genImage.media) {
          throw new Error(`Missing generated image ${imageId}`);
        }
        return {
          socialPostId: postId,
          mediaId: genImage.media.id,
          mimeType: genImage.media.mimeType,
          origin: 'genImage' as const,
          sortOrder: index,
        };
      }),
    ),
  );

  if (createError !== null) {
    logger.error('Failed to attach images to LinkedIn draft', { createError });
    return 'Failed to attach the selected images.';
  }

  return null;
}
