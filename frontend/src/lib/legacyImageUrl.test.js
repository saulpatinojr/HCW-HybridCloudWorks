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
import {
  OPEN_TALK_PICTURES,
  openTalkPicture,
} from '../../../functions/src/lib/gallery/talk-pictures.js';
import {
  failedBeforePageStarted,
  isRetiredStorageUrl,
  recoverLegacyImageUrl,
} from './legacyImageUrl';

const BUCKET = 'hybridcloudworks-61e8d.appspot.com';
const firebase = (path, bucket = BUCKET) =>
  `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=example`;
const google = (path, bucket = BUCKET) => `https://storage.googleapis.com/${bucket}/${path}`;

const PATHS = [
  'covers/1775288380237-hero.png',
  'blogs/post-1/images/a.webp',
  'certifications/doc-1/images/badge.png',
  'content/draft.png',
  'image-gallery/manual/a.png',
  'image-gallery/manual/with space (1).png',
  'published-images/a.webp',
  'draft-images/p/a.png',
  'character/a.png',
  'listen-and-learn/a.png',
  'database/blogs/p/a.png',
  'database/covers',
  'articles/a.png',
  'covers/_a.png',
  'covers//a.png',
  `covers/${'a'.repeat(301)}.png`,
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
    [firebase('image-gallery/manual/a.png'), '/api/public/media/covers/image-gallery/manual/a.png'],
    [firebase('database/blogs/p/a.png'), '/api/public/media/blogs/database/p/a.png'],
    [firebase('covers/my photo (1).png'), '/api/public/media/covers/my_photo__1_.png'],
    [google('covers/a.png').replace('https://', 'HTTP://'), '/api/public/media/covers/a.png'],
  ])('answers the Azure address for %s', (old, now) => {
    expect(recoverLegacyImageUrl(old)).toBe(now);
  });

  it.each([
    firebase('articles/a.png'),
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

it.each(OPEN_TALK_PICTURES)('asks for the talk picture %s by a name the server opens', (name) => {
  const old = name.startsWith('database/')
    ? google(`database/speakerevents/${name.slice('database/'.length)}`)
    : firebase(`speakerevents/${name}`);
  const [, container, path] = recoverLegacyImageUrl(old).match(
    /^\/api\/public\/media\/([^/]+)\/(.+)$/
  );
  expect(isValidBlobPath(path)).toBe(true);
  expect(openTalkPicture(container, path)).toBe(name);
});

it('knows the two retired hosts, whatever the bucket, and no other Google address', () => {
  expect(isRetiredStorageUrl(google('a.png', 'another-bucket'))).toBe(true);
  expect(isRetiredStorageUrl(firebase('a.png'))).toBe(true);
  expect(isRetiredStorageUrl('https://fonts.googleapis.com/css2?family=Roboto')).toBe(false);
  expect(isRetiredStorageUrl('constructor')).toBe(false);
});

describe('failedBeforePageStarted', () => {
  const failed = {
    currentSrc: 'https://example.com/a.png',
    complete: true,
    naturalWidth: 0,
    loading: 'auto',
  };

  it('is true only for a picture that was asked for and has nothing to show', () => {
    expect(failedBeforePageStarted(failed)).toBe(true);
  });

  it.each([
    ['still loading', { complete: false }],
    ['drawn', { naturalWidth: 10 }],
    ['lazy, so perhaps not asked for yet', { loading: 'lazy' }],
    ['an SVG, which may have no size', { currentSrc: '/a.svg?v=2' }],
    ['an SVG in the page itself', { currentSrc: 'data:image/svg+xml,x' }],
    ['without an address', { currentSrc: '' }],
  ])('leaves alone a picture that is %s', (_name, change) => {
    expect(failedBeforePageStarted({ ...failed, ...change })).toBe(false);
  });

  it('leaves alone no picture at all', () => {
    expect(failedBeforePageStarted(null)).toBe(false);
  });
});
