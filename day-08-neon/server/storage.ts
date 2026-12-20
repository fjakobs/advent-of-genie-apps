import { randomUUID } from 'node:crypto';
import { CopyObjectCommand, DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const bucket = 'fitting-room-images';
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp';
export type ImageKind = 'items' | 'photos' | 'hair' | 'looks' | 'profiles' | 'uploads';
const extensions: Record<ImageMime, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
let client: S3Client | undefined;
function s3() {
  if (!client) {
    const { AWS_REGION, AWS_ENDPOINT_URL_S3, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY } = process.env;
    if (!AWS_REGION || !AWS_ENDPOINT_URL_S3 || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) throw new Error('Object storage is not configured');
    client = new S3Client({ region: AWS_REGION, endpoint: AWS_ENDPOINT_URL_S3, forcePathStyle: true, credentials: { accessKeyId: AWS_ACCESS_KEY_ID, secretAccessKey: AWS_SECRET_ACCESS_KEY }, requestChecksumCalculation: 'WHEN_REQUIRED' });
  }
  return client;
}
export function userPrefix(userId: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(userId)) throw new Error('Invalid user ID');
  return `users/${userId}/`;
}
export function objectKey(userId: string, kind: ImageKind, mime: ImageMime) {
  const ext = extensions[mime];
  if (!ext) throw new Error('Unsupported image format');
  return `${userPrefix(userId)}${kind}/${randomUUID()}.${ext}`;
}
function assertOwned(userId: string, key: string) {
  if (!key.startsWith(userPrefix(userId)) || !/^users\/[a-zA-Z0-9_-]+\/(items|photos|hair|looks|profiles|uploads)\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(key)) throw new Error('Object does not belong to user');
}
export async function putImage(userId: string, key: string, bytes: Buffer, mime: string) {
  assertOwned(userId, key);
  await s3().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: mime }));
}
export async function getImage(userId: string, key: string): Promise<Buffer> {
  assertOwned(userId, key);
  const result = await s3().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!result.Body) throw new Error('Image not found');
  return Buffer.from(await result.Body.transformToByteArray());
}
export async function copyImage(userId: string, source: string, destination: string) {
  assertOwned(userId, source); assertOwned(userId, destination);
  await s3().send(new CopyObjectCommand({ Bucket: bucket, Key: destination, CopySource: encodeURIComponent(`${bucket}/${source}`) }));
}
export async function headImage(userId: string, key: string) {
  assertOwned(userId, key);
  return s3().send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
}
export async function uploadUrl(userId: string, key: string, mime: ImageMime, size: number) {
  assertOwned(userId, key);
  if (!Number.isSafeInteger(size) || size < 1 || size > MAX_UPLOAD_BYTES) throw new Error('Invalid upload size');
  return getSignedUrl(s3(), new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: mime, ContentLength: size }), { expiresIn: 120, signableHeaders: new Set(['content-type', 'content-length']) });
}
export async function imageUrl(userId: string, key: string, mime: string) {
  assertOwned(userId, key);
  return getSignedUrl(s3(), new GetObjectCommand({ Bucket: bucket, Key: key, ResponseContentType: mime, ResponseContentDisposition: 'inline', ResponseCacheControl: 'private, no-store' }), { expiresIn: 60 });
}
export async function deleteImages(userId: string, keys: (string | null | undefined)[]) {
  const unique = [...new Set(keys.filter((v): v is string => !!v))];
  for (const key of unique) assertOwned(userId, key);
  for (let i = 0; i < unique.length; i += 1000) {
    const result = await s3().send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: unique.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true } }));
    if (result.Errors?.length) throw new Error('Unable to delete image');
  }
}
export async function deleteUserImages(userId: string) {
  const prefix = userPrefix(userId);
  while (true) {
    const list = await s3().send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }));
    const keys = (list.Contents ?? []).map((x) => x.Key).filter((key): key is string => !!key);
    if (!keys.length) break;
    await deleteImages(userId, keys);
  }
}
