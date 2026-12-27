import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import CuratedArticlesGrid from './CuratedArticlesGrid';

vi.mock('@/hooks/useGenerateCuratedImages', () => ({
  useGenerateCuratedImages: () => ({ imageMap: {}, generateImagesForArticles: vi.fn() }),
}));
vi.mock('@/components/animations', () => ({ ScrollTrigger: ({ children }) => children }));

const OLD =
  'https://storage.googleapis.com/hybridcloudworks-61e8d.appspot.com/covers/old-cover.png';
const show = (fields) =>
  render(
    <MemoryRouter>
      <CuratedArticlesGrid articles={[{ id: 'a1', Title: 'A made-up article', ...fields }]} />
    </MemoryRouter>
  );

it('keeps a newer cover ahead of one recovered from the old storage', () => {
  const { container } = show({
    altCoverImage: OLD,
    contentImageUrl: 'https://example.com/new.png',
  });
  expect(container.querySelector('img')).toHaveAttribute('src', 'https://example.com/new.png');
});

it('uses the recovered cover when there is no other, and a drawn one when it fails', () => {
  const { container } = show({ altCoverImage: OLD });
  const cover = container.querySelector('img');
  expect(cover.getAttribute('src')).toContain('/api/public/media/covers/old-cover.png');
  fireEvent.error(cover);
  expect(container.querySelector('img')).toBeNull();
  expect(container.querySelector('svg[data-cover-art]')).not.toBeNull();
});
