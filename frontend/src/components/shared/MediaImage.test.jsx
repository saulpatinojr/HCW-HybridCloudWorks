import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MediaImage from './MediaImage';

describe('MediaImage', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('resolves site-relative /api/public/media URLs against VITE_AZURE_FUNCTIONS_URL', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_AZURE_FUNCTIONS_URL', 'https://api-azure.hybridcloudworks.com/api');
    const { default: FreshMediaImage } = await import('./MediaImage');
    render(<FreshMediaImage src="/api/public/media/covers/hero.webp" alt="Hero cover" />);
    const img = screen.getByRole('img', { name: 'Hero cover' });
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute(
      'src',
      'https://api-azure.hybridcloudworks.com/api/public/media/covers/hero.webp'
    );
  });

  it('renders fallback placeholder on load error and shows Missing file badge when requested', () => {
    render(
      <MediaImage
        src="https://example.com/missing.png"
        alt="Broken tile"
        showMissingBadge
      />
    );
    const img = screen.getByRole('img', { name: 'Broken tile' });
    fireEvent.error(img);

    expect(screen.getByText('Missing file')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Broken tile' })).toHaveAttribute(
      'data-media-missing',
      'true'
    );
  });

  it('resets error state automatically when src changes', () => {
    const { rerender } = render(
      <MediaImage src="https://example.com/a.png" alt="Preview" showMissingBadge />
    );
    fireEvent.error(screen.getByRole('img', { name: 'Preview' }));
    expect(screen.getByText('Missing file')).toBeInTheDocument();

    rerender(<MediaImage src="https://example.com/b.png" alt="Preview" showMissingBadge />);
    const img = screen.getByRole('img', { name: 'Preview' });
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('src', 'https://example.com/b.png');
  });

  it('treats retired Firebase Storage URLs and unsafe protocols as missing', () => {
    const { rerender } = render(
      <MediaImage
        src="https://storage.googleapis.com/old-bucket/cover.png"
        alt="Legacy"
        showMissingBadge
      />
    );
    expect(screen.getByText('Missing file')).toBeInTheDocument();

    rerender(<MediaImage src="javascript:alert(1)" alt="Unsafe" showMissingBadge />);
    expect(screen.getByText('Missing file')).toBeInTheDocument();
  });
});
