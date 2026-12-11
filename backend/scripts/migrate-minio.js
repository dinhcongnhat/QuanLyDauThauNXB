const {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  S3Client,
  paginateListObjectsV2,
} = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');

function storageConfig(prefix) {
  const required = (name) => {
    const key = `${prefix}_${name}`;
    const value = process.env[key];
    if (!value?.trim()) throw new Error(`Missing ${key}`);
    return value;
  };
  const url = new URL(required('URL'));
  if (!['http:', 'https:'].includes(url.protocol)
      || url.username || url.password || url.pathname !== '/'
      || url.search || url.hash) {
    throw new Error(`${prefix}_URL must be the storage origin`);
  }
  const region = process.env[`${prefix}_REGION`] || 'us-east-1';
  return {
    bucket: required('BUCKET'),
    region,
    client: new S3Client({
      endpoint: url.href,
      region,
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: required('ACCESS_KEY'),
        secretAccessKey: required('SECRET_KEY'),
      },
    }),
  };
}

async function migrate() {
  const source = storageConfig('MIGRATION_SOURCE');
  const target = storageConfig('MIGRATION_TARGET');
  try {
    await target.client.send(new HeadBucketCommand({ Bucket: target.bucket }));
  } catch (error) {
    if (error.$metadata?.httpStatusCode !== 404) throw error;
    await target.client.send(new CreateBucketCommand({
      Bucket: target.bucket,
      ...(target.region === 'us-east-1'
        ? {}
        : { CreateBucketConfiguration: { LocationConstraint: target.region } }),
    }));
  }

  let count = 0;
  for await (const page of paginateListObjectsV2({ client: source.client }, { Bucket: source.bucket })) {
    for (const { Key } of page.Contents || []) {
      if (!Key) continue;
      const object = await source.client.send(new GetObjectCommand({ Bucket: source.bucket, Key }));
      if (!object.Body) throw new Error('Storage returned no object body');
      await new Upload({
        client: target.client,
        params: {
          Bucket: target.bucket,
          Key,
          Body: object.Body,
          ContentLength: object.ContentLength,
          ContentType: object.ContentType,
          ContentDisposition: object.ContentDisposition,
          ContentEncoding: object.ContentEncoding,
          CacheControl: object.CacheControl,
          Metadata: object.Metadata,
        },
      }).done();
      count++;
    }
  }
  console.log(`Migration complete. Migrated ${count} objects.`);
}

migrate().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
