import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ImageEditorModal, {
  computeCropForAspect,
  computeOutputDimensions,
} from './ImageEditorModal';

vi.mock('@/lib/api', () => ({
  postJSON: vi.fn(async () => ({
    success: true,
    id: 'img-1',
    imageUrl: '/api/public/media/covers/image-gallery/edited/new.webp',
    width: 1280,
    height: 720,
    propagatedCount: 1,
  })),
}));

import { postJSON } from '@/lib/api';

describe('ImageEditorModal math helpers', () => {
  it('computes centered aspect crops and applies maxWidth scaling', () => {
    expect(computeCropForAspect(2000, 1000, 1)).toEqual({
      left: 500,
      top: 0,
      width: 1000,
      height: 1000,
    });
    const out = computeOutputDimensions(2000, 1000, {
      rotate: 0,
      aspectKey: '16:9',
      maxWidth: '1280',
    });
    expect(out.width).toBe(1280);
    expect(out.height).toBe(720);
    expect(out.crop).toEqual({ left: 111, top: 0, width: 1778, height: 1000 });
  });
});

describe('ImageEditorModal Reset', () => {
  it('puts "update the pages that use this image" back on with the other controls', async () => {
    postJSON.mockClear();
    render(
      <ImageEditorModal
        open
        onOpenChange={vi.fn()}
        item={{
          id: 'img-1',
          title: 'Hero Banner',
          galleryCollection: 'generated_content_images',
          imageUrl: '/api/public/media/covers/hero.png',
          width: 2000,
          height: 1000,
        }}
        onTransformed={vi.fn()}
      />
    );
    const [propagate] = screen.getAllByRole('checkbox').filter((box) => box.checked);
    expect(propagate).toBeChecked();
    fireEvent.click(propagate);
    expect(propagate).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /Reset/ }));
    expect(propagate).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'Save new version' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    expect(postJSON.mock.calls[0][1]).toMatchObject({ propagateToContent: true });
  });
});

describe('ImageEditorModal component', () => {
  it('submits crop, rotate, format, and propagateToContent to cms/images/{id}/transform', async () => {
    const onTransformed = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ImageEditorModal
        open
        onOpenChange={onOpenChange}
        item={{
          id: 'img-1',
          title: 'Hero Banner',
          galleryCollection: 'generated_content_images',
          imageUrl: '/api/public/media/covers/hero.png',
          width: 2000,
          height: 1000,
        }}
        onTransformed={onTransformed}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '16:9 Hero' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rotate 90 degrees right' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save new version' }));

    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    expect(postJSON).toHaveBeenCalledWith(
      'cms/images/img-1/transform',
      expect.objectContaining({
        collection: 'generated_content_images',
        rotate: 90,
        format: 'webp',
        propagateToContent: true,
        crop: expect.objectContaining({ width: 1000, height: 563 }),
      })
    );
    expect(onTransformed).toHaveBeenCalled();
  });
});
