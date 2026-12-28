import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import PlacePicturesButton from './PlacePicturesButton';

const PICTURES = [
  {
    imageUrl: '/api/public/media/covers/a.png',
    after: 'still on at midnight',
    align: 'right',
    caption: 'A.',
  },
];

describe('Place the pictures', () => {
  it('puts the pictures in the body, and saves nothing', () => {
    const onChange = vi.fn();
    render(
      <PlacePicturesButton
        body="It was still on at midnight."
        pictures={PICTURES}
        onChange={onChange}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Place the pictures (1)' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toContain('<module type="picture" align="right">');
  });

  it('is not there when there is nothing to place', () => {
    const { container } = render(
      <PlacePicturesButton body="Another text." pictures={PICTURES} onChange={() => {}} />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
