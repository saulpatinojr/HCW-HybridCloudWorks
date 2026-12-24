import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PictureModule } from './InlineModules';

const PRIVATE =
  'https://firebasestorage.googleapis.com/v0/b/hybridcloudworks-61e8d.appspot.com/o/image-gallery%2Fmanual%2Fa.png?alt=media';

describe('PictureModule', () => {
  it('draws a picture that exists', () => {
    render(<PictureModule imageUrl="https://example.com/a.png" caption="A made-up picture" />);
    expect(screen.getByRole('img', { name: 'A made-up picture' })).toHaveAttribute(
      'src',
      'https://example.com/a.png'
    );
  });

  it('leaves nothing for a reader when the file is gone and there is no caption', () => {
    const { container, rerender } = render(<PictureModule imageUrl={PRIVATE} />);
    expect(container).toBeEmptyDOMElement();

    rerender(<PictureModule imageUrl="https://example.com/gone.png" />);
    fireEvent.error(screen.getByRole('img'));
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps the caption of a picture that is gone', () => {
    render(<PictureModule imageUrl={PRIVATE} caption="Still worth reading" />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Still worth reading')).toBeInTheDocument();
  });

  it('reads a picture in a public folder of the old storage from its copy', () => {
    render(<PictureModule imageUrl={PRIVATE.replace('image-gallery%2Fmanual', 'covers')} />);
    expect(screen.getByRole('img').getAttribute('src')).toContain('/api/public/media/covers/a.png');
  });

  it('marks it in the editor, where it can be replaced', () => {
    const editing = (imageUrl) => <PictureModule imageUrl={imageUrl} onEdit={vi.fn()} />;
    const { rerender } = render(editing(PRIVATE));
    expect(screen.getByText('Missing file')).toBeInTheDocument();

    rerender(editing('https://example.com/a.png'));
    expect(screen.queryByText('Missing file')).toBeNull();
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByText('Missing file')).toBeInTheDocument();
  });
});
