import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import InteractiveDiagram from './InteractiveDiagram';

describe('InteractiveDiagram', () => {
  it('places the pins in a box of the picture’s own shape, not in the frame around it', () => {
    render(
      <InteractiveDiagram
        imageUrl="https://example.com/wide.png"
        hotspots={[{ id: 'gateway', x: 25, y: 50, label: 'Gateway' }]}
      />
    );
    const picture = screen.getByAltText('Architecture Diagram');
    Object.defineProperties(picture, {
      naturalWidth: { value: 1600, configurable: true },
      naturalHeight: { value: 800, configurable: true },
    });
    fireEvent.load(picture);

    const box = screen.getByTestId('diagram-picture');
    expect(box.style.aspectRatio).toMatch(/^2( \/ 1)?$/);
    expect(box).toContainElement(screen.getByRole('button', { name: 'Gateway' }));
    expect(box).toContainElement(picture);
  });
});
