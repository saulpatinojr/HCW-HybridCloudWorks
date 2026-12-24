import { expect, it } from 'vitest';
import { normalizeArticle } from './blogPostModel';

const old = (name) =>
  `https://firebasestorage.googleapis.com/v0/b/hybridcloudworks-61e8d.appspot.com/o/covers%2F${name}?alt=media`;

it('keeps the smaller sizes of a cover recovered from the old storage', () => {
  const variants = { 640: old('a-640.webp') };
  const post = normalizeArticle({ altCoverImage: old('a.png'), altCoverImageVariants: variants });
  expect(post.imageUrl).toBe('/api/public/media/covers/a.png');
  expect(post.imageVariants).toBe(variants);
});
