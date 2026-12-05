/**
 * The image order box on a phone (#2064, item 8): the "Selected" mark beside
 * an image's place ran past the box's right edge, because the badges sat on
 * one line that could not wrap and the buttons beside them could be squeezed.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ImageOrderManager } from './ImageOrderManager';

vi.mock('@/components/shared/MediaImage', () => ({
  default: ({ alt, className }) => <img alt={alt} className={className} />,
}));

const images = [
  { id: 'a', url: 'https://example.com/a.png', sourceLabel: 'Selected' },
  { id: 'b', url: 'https://example.com/b.png', sourceLabel: 'Selected' },
];

describe('ImageOrderManager on a narrow screen', () => {
  it('lets the badges wrap inside the row instead of running past it', () => {
    render(<ImageOrderManager images={images} onChange={vi.fn()} onRemove={vi.fn()} />);
    const rows = screen.getAllByTestId('image-badges');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toHaveClass('flex-wrap');
      expect(row.parentElement).toHaveClass('min-w-0', 'flex-1');
    }
    expect(screen.getAllByText('Selected')[0]).toHaveClass('max-w-full');
  });

  it('keeps the open and remove buttons and the image at their size', () => {
    render(<ImageOrderManager images={images} onChange={vi.fn()} onRemove={vi.fn()} />);
    const [remove] = screen.getAllByRole('button', { name: 'Remove image' });
    expect(remove.parentElement).toHaveClass('shrink-0');
    expect(screen.getByAltText('Image 1')).toHaveClass('h-12', 'w-16', 'sm:w-20', 'shrink-0');
  });
});
