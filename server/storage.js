import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

export const maxPdfBytes = 24 * 1024 * 1024;
export const pdfPartBytes = 4 * 1024 * 1024;
const nonceBytes = 12;
const tagBytes = 16;

export function createStorage({ client: providedClient } = {}) {
  const { R2_ACCOUNT_ID: accountId, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey,
    R2_BUCKET_NAME: Bucket, R2_ENCRYPTION_KEY: key, R2_OBJECT_PREFIX: prefix = 'cu-bcom-library/v1/' } = process.env;

  if (![accountId, accessKeyId, secretAccessKey, Bucket, key].some(Boolean)) return null;
  if (!/^[a-f\d]{32}$/i.test(accountId ?? '') || !accessKeyId || !secretAccessKey || !Bucket ||
      !/^[a-f\d]{64}$/i.test(key ?? '') || !/^[\w/-]+\/$/.test(prefix)) {
    throw new Error('Set the full R2 configuration, including a 64-character hex encryption key and a prefix ending in /.');
  }

  const encryptionKey = Buffer.from(key, 'hex');
  const client = providedClient ?? new S3Client({
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    region: 'auto',
    credentials: { accessKeyId, secretAccessKey },
    requestHandler: { connectionTimeout: 5_000, requestTimeout: 45_000, throwOnRequestTimeout: true },
  });
  function encrypt(label, bytes) {
    const nonce = randomBytes(nonceBytes);
    const cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce);
    cipher.setAAD(Buffer.from(label));
    const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
  }

  function decrypt(label, bytes) {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, bytes.subarray(0, nonceBytes));
    decipher.setAAD(Buffer.from(label));
    decipher.setAuthTag(bytes.subarray(nonceBytes, nonceBytes + tagBytes));
    return Buffer.concat([decipher.update(bytes.subarray(nonceBytes + tagBytes)), decipher.final()]);
  }

  return {
    encrypt,
    decrypt,
    async put(id, pdf) {
      const Key = `${prefix}${id}.bin`;
      await client.send(new PutObjectCommand({
        Bucket, Key, Body: encrypt(Key, pdf), ContentType: 'application/octet-stream',
      }));
      return Key;
    },
    async get(Key) {
      const result = await client.send(new GetObjectCommand({ Bucket, Key }));
      if (!result.Body || result.ContentLength < nonceBytes + tagBytes || result.ContentLength > maxPdfBytes + nonceBytes + tagBytes) {
        result.Body?.destroy();
        throw new Error('Unexpected R2 object length.');
      }
      return decrypt(Key, Buffer.from(await result.Body.transformToByteArray()));
    },
    async remove(Key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key }));
    },
  };
}
