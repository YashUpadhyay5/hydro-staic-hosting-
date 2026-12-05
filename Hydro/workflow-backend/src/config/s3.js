import { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { env } from './env.js';

const baseConfig = {
  region: env.S3_REGION,
  forcePathStyle: env.S3_FORCE_PATH_STYLE,
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
  },
};

export const s3InternalClient = new S3Client({
  ...baseConfig,
  endpoint: env.S3_ENDPOINT,
});

// Separate public endpoint client ensures AWS v4 Host signatures match browser requests
export const s3PublicClient = new S3Client({
  ...baseConfig,
  endpoint: env.S3_PUBLIC_ENDPOINT,
});

export async function testS3Connection() {
  await s3InternalClient.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
}
