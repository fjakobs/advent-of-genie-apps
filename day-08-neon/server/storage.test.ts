import { beforeEach, describe, expect, test, vi } from 'vitest';

const mock = vi.hoisted(() => ({ send: vi.fn(), sign: vi.fn(async () => 'signed-url') }));
vi.mock('@aws-sdk/client-s3', () => {
  class Command { constructor(public input: unknown) {} }
  return {
    S3Client: class { send = mock.send; },
    PutObjectCommand: class PutObjectCommand extends Command {}, GetObjectCommand: class GetObjectCommand extends Command {},
    HeadObjectCommand: class HeadObjectCommand extends Command {}, CopyObjectCommand: class CopyObjectCommand extends Command {},
    ListObjectsV2Command: class ListObjectsV2Command extends Command {}, DeleteObjectsCommand: class DeleteObjectsCommand extends Command {},
  };
});
vi.mock('@aws-sdk/s3-request-presigner', () => ({ getSignedUrl: mock.sign }));
import { deleteImages, deleteUserImages, getImage, imageUrl, objectKey, putImage, uploadUrl } from './storage.js';

beforeEach(() => {
  mock.send.mockReset(); mock.sign.mockClear();
  process.env.AWS_REGION = 'test'; process.env.AWS_ENDPOINT_URL_S3 = 'https://storage.invalid';
  process.env.AWS_ACCESS_KEY_ID = 'test'; process.env.AWS_SECRET_ACCESS_KEY = 'test';
});
describe('object ownership', () => {
  test('generates unique keys in the exact owner prefix and format', () => {
    const a = objectKey('user-a', 'items', 'image/jpeg');
    expect(a).toMatch(/^users\/user-a\/items\/[a-f0-9-]{36}\.jpg$/);
    expect(objectKey('user-a', 'items', 'image/jpeg')).not.toBe(a);
    expect(() => objectKey('../user-b', 'items', 'image/png')).toThrow();
  });
  test('refuses reading, signing, writing or deleting another owner’s keys', async () => {
    const other = objectKey('user-b', 'items', 'image/jpeg');
    await expect(getImage('user-a', other)).rejects.toThrow();
    await expect(imageUrl('user-a', other, 'image/jpeg')).rejects.toThrow();
    await expect(putImage('user-a', other, Buffer.from('x'), 'image/jpeg')).rejects.toThrow();
    await expect(deleteImages('user-a', [other])).rejects.toThrow();
    expect(mock.send).not.toHaveBeenCalled(); expect(mock.sign).not.toHaveBeenCalled();
  });
  test('constrains presigned PUT type and size', async () => {
    const key = objectKey('user-a', 'uploads', 'image/png');
    await uploadUrl('user-a', key, 'image/png', 123);
    const [, command, options] = mock.sign.mock.calls[0] as unknown as [unknown, { input: { Key: string; ContentType: string; ContentLength: number } }, { signableHeaders: Set<string> }];
    expect(command.input).toMatchObject({ Key: key, ContentType: 'image/png', ContentLength: 123 });
    expect(options.signableHeaders).toEqual(new Set(['content-type', 'content-length']));
    await expect(uploadUrl('user-a', key, 'image/png', 9 * 1024 * 1024)).rejects.toThrow();
  });
  test('lists and deletes only the owner’s objects', async () => {
    const key = objectKey('user-a', 'items', 'image/jpeg');
    mock.send.mockResolvedValueOnce({ Contents: [{ Key: key }] }).mockResolvedValueOnce({}).mockResolvedValueOnce({ Contents: [] });
    await deleteUserImages('user-a');
    expect(mock.send.mock.calls[0]?.[0].input.Prefix).toBe('users/user-a/');
    expect(mock.send.mock.calls[1]?.[0].input.Delete.Objects).toEqual([{ Key: key }]);
  });
  test('refuses unexpected keys returned by storage', async () => {
    mock.send.mockResolvedValueOnce({ Contents: [{ Key: objectKey('user-b', 'items', 'image/jpeg') }] });
    await expect(deleteUserImages('user-a')).rejects.toThrow();
    expect(mock.send).toHaveBeenCalledTimes(1);
  });
});
