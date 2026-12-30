import { config } from '@repo/config';

/** Same bucket as images, so mp4s use the public domain. */
export function getVideoGenBucketNameForUser(userId: string): {
  bucketName: string;
  prefix: string;
} {
  return {
    bucketName: config.s3ImagesBucketName,
    prefix: `${userId}/videos/generated`,
  };
}

/** A gen_images frame reuses that image's key instead. */
export function getVideoFrameBucketNameForUser(userId: string): {
  bucketName: string;
  prefix: string;
} {
  return {
    bucketName: config.s3ImagesBucketName,
    prefix: `${userId}/videos/frames`,
  };
}

/** No public URL: the .bin is never served to the browser. */
export function getVideoDraftBucketNameForUser(userId: string): {
  bucketName: string;
  prefix: string;
} {
  return {
    bucketName: config.s3ImagesBucketName,
    prefix: `${userId}/videos/drafts`,
  };
}
