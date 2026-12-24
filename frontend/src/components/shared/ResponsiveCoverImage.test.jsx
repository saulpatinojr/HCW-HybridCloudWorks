import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ResponsiveCoverImage from './ResponsiveCoverImage';

describe('ResponsiveCoverImage', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('resolves src and srcSet variants against VITE_AZURE_FUNCTIONS_URL and strips dead Firebase URLs', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_AZURE_FUNCTIONS_URL', 'https://api-azure.hybridcloudworks.com/api');
    const { default: FreshResponsiveCoverImage } = await import('./ResponsiveCoverImage');
    render(
      <FreshResponsiveCoverImage
        src="/api/public/media/covers/hero.png"
        variants={{
          640: '/api/public/media/covers/hero-640w.webp',
          1280: 'https://storage.googleapis.com/old-bucket/hero-1280w.webp',
          2048: '/api/public/media/covers/hero-2048w.webp',
        }}
        alt="Article hero"
      />
    );

    const img = screen.getByRole('img', { name: 'Article hero' });
    expect(img).toHaveAttribute(
      'src',
      'https://api-azure.hybridcloudworks.com/api/public/media/covers/hero.png'
    );
    expect(img).toHaveAttribute(
      'srcset',
      'https://api-azure.hybridcloudworks.com/api/public/media/covers/hero-640w.webp 640w, https://api-azure.hybridcloudworks.com/api/public/media/covers/hero-2048w.webp 2048w'
    );
  });

  it('renders nothing when src is a retired Firebase URL', () => {
    const { container } = render(
      <ResponsiveCoverImage
        src="https://firebasestorage.googleapis.com/v0/b/old/o/hero.png?alt=media"
        alt="Dead hero"
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('drops the smaller sizes when one fails, then the picture when it fails too', () => {
    const onError = vi.fn();
    const { container } = render(
      <ResponsiveCoverImage
        src="/m/hero.png"
        variants={{ 640: '/m/hero-640w.webp' }}
        alt="Hero"
        onError={onError}
      />
    );
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByRole('img')).toHaveAttribute('src', '/m/hero.png');
    expect(screen.getByRole('img')).not.toHaveAttribute('srcset');
    fireEvent.error(screen.getByRole('img'));
    expect(container.firstChild).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
