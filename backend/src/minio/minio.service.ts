import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  DeleteBucketPolicyCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createStorageClient, ensureStorageBucket } from './s3-client';

@Injectable()
export class MinioService implements OnModuleInit {
  private readonly client = createStorageClient();
  private readonly bucket = process.env.MINIO_BUCKET || 'qldanxb';

  async onModuleInit() {
    await ensureStorageBucket(this.client, this.bucket);
    // A legacy anonymous policy must be removed before the API serves files.
    try {
      await this.client.send(new DeleteBucketPolicyCommand({ Bucket: this.bucket }));
    } catch (error) {
      if (!(error instanceof Error && error.name === 'NoSuchBucketPolicy')) throw error;
    }
    console.log('[MinioService] Private bucket ready:', this.bucket);
  }

  async upload(objectName: string, buffer: Buffer, contentType: string): Promise<string> {
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: objectName,
      Body: buffer,
      ContentLength: buffer.length,
      ContentType: contentType,
    }));
    return objectName;
  }

  async download(objectName: string): Promise<Buffer> {
    const result = await this.client.send(new GetObjectCommand({
      Bucket: this.bucket,
      Key: objectName,
    }));
    if (!result.Body) throw new Error('Storage returned no object body');
    return Buffer.from(await result.Body.transformToByteArray());
  }

  async getPresignedUrl(objectName: string, expiry = 3600): Promise<string> {
    const signed = await getSignedUrl(this.client, new GetObjectCommand({
      Bucket: this.bucket,
      Key: objectName,
    }), { expiresIn: expiry });
    const appUrl = process.env.APP_URL || '';
    if (appUrl && !appUrl.includes('localhost:4000')) {
      const url = new URL(signed);
      return `${url.pathname}${url.search}`;
    }
    return signed;
  }

  async delete(objectName: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: objectName }));
  }

  async exists(objectName: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: objectName }));
      return true;
    } catch {
      return false;
    }
  }
}
