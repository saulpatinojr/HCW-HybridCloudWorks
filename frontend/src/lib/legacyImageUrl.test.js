/**
 * Pictures from the old Google storage are read from their copy in Azure (owner-approved
 * 2026-12-24), and the browser reads an old address the way the server does.
 */
import { describe, expect, it } from 'vitest';
import {
  PUBLIC_MEDIA_CONTAINERS,
  isValidBlobPath,
  mediaUrlFor,
} from '../../../functions/src/lib/blob-paths.js';
import { parseStorageRef } from '../../../functions/src/lib/gallery/storage-ref.js';
import { isRetiredStorageUrl, recoverLegacyImageUrl } from './legacyImageUrl';

const BUCKET = 'hybridcloudworks-61e8d.appspot.com';
const firebase = (path, bucket = BUCKET) =>
  `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=example`;
const google = (path, bucket = BUCKET) => `https://storage.googleapis.com/${bucket}/${path}`;

const PATHS = [
  'covers/1775288380237-hero.png',
  'blogs/post-1/images/a.webp',
  'certifications/doc-1/images/badge.png',
  'content/draft.png',
  'speakerevents/a.png',
  'image-gallery/manual/a.png',
  'covers/',
  'covers/a//',
  'covers/with space.png',
  'covers/a..png',
  'hero.png',
];

describe('recoverLegacyImageUrl', () => {
  it.each([
    [firebase('covers/a-hero.png'), '/api/public/media/covers/a-hero.png'],
    [google('blogs/post-1/a.webp'), '/api/public/media/blogs/post-1/a.webp'],
    [google('covers/a.png').replace('https://', 'HTTP://'), '/api/public/media/covers/a.png'],
  ])('answers the Azure address for %s', (old, now) => {
    expect(recoverLegacyImageUrl(old)).toBe(now);
  });

  it.each([
    firebase('image-gallery/manual/a.png'),
    firebase('content/draft.png'),
    firebase('covers/a.png', 'another-bucket'),
    google('covers/a.png', 'another-bucket'),
    google('covers/%E0%A4%A.png'),
    firebase('covers/../content/draft.png'),
    'https://example.com/covers/a.png',
    '/api/public/media/covers/a.png',
    '',
    undefined,
  ])('answers null for %s', (value) => {
    expect(recoverLegacyImageUrl(value)).toBeNull();
  });

  it.each(PATHS.flatMap((path) => [firebase(path), google(path)]))(
    'agrees with the server on %s',
    (old) => {
      const ref = parseStorageRef(old);
      const served =
        ref && PUBLIC_MEDIA_CONTAINERS.has(ref.container) && isValidBlobPath(ref.blobName);
      expect(recoverLegacyImageUrl(old)).toBe(
        served ? mediaUrlFor(ref.container, ref.blobName) : null
      );
    }
  );
});

it('knows the two retired hosts, whatever the bucket, and no other Google address', () => {
  expect(isRetiredStorageUrl(google('a.png', 'another-bucket'))).toBe(true);
  expect(isRetiredStorageUrl(firebase('a.png'))).toBe(true);
  expect(isRetiredStorageUrl('https://fonts.googleapis.com/css2?family=Roboto')).toBe(false);
  expect(isRetiredStorageUrl('constructor')).toBe(false);
});
