import { config } from '@repo/config';

export function getImgGenBucketNameForUser(userId: string): {
  bucketName: string;
  prefix: string;
} {
  return {
    bucketName: config.s3ImagesBucketName,
    prefix: `${userId}/images/generated`,
  };
}

/** Never hand-roll this domain: a mistyped one 404s silently. */
export function toPublicMediaUrl(key: string): string {
  return `${config.mediaUrl}/${key}`;
}
