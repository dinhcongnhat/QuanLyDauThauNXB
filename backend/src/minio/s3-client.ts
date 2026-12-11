import {
  type BucketLocationConstraint,
  CreateBucketCommand,
  HeadBucketCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { requiredEnv } from '../utils/required-env';

export function createStorageClient(endpointOverride?: string, portOverride?: string) {
  const host = endpointOverride || requiredEnv('MINIO_ENDPOINT');
  const protocol = process.env.MINIO_USE_SSL === 'true' ? 'https' : 'http';
  const port = portOverride || process.env.MINIO_PORT || (protocol === 'https' ? '443' : '9000');
  const endpoint = new URL(`${protocol}://${host}:${port}`);
  return new S3Client({
    endpoint: endpoint.href,
    region: process.env.MINIO_REGION || 'us-east-1',
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: requiredEnv('MINIO_ACCESS_KEY'),
      secretAccessKey: requiredEnv('MINIO_SECRET_KEY'),
    },
  });
}

export async function storageBucketExists(client: S3Client, bucket: string) {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return true;
  } catch (error) {
    if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) {
      return false;
    }
    throw error;
  }
}

export async function ensureStorageBucket(client: S3Client, bucket: string) {
  if (await storageBucketExists(client, bucket)) return;
  const region = await client.config.region();
  await client.send(new CreateBucketCommand({
    Bucket: bucket,
    ...(region === 'us-east-1'
      ? {}
      : { CreateBucketConfiguration: { LocationConstraint: region as BucketLocationConstraint } }),
  }));
}
