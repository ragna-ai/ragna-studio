import { config } from '@repo/config';
import S3mini from 's3mini';

export function createS3Client(bucketName: string): S3mini {
  return new S3mini({
    endpoint: `${config.s3Endpoint}/${bucketName}`,
    region: config.s3Region,
    accessKeyId: config.s3AccessKeyId,
    secretAccessKey: config.getSecret('S3_SECRET_ACCESS_KEY') || '',
  });
}
