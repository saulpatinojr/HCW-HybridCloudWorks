import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, it, expect } from 'vitest';
import { toneClasses } from '@/lib/status';
import ServicePageHeader from './ServicePageHeader';

const renderHeader = (connected) =>
  render(
    <MemoryRouter>
      <ServicePageHeader title="Example" service="Example Store" connected={connected} />
    </MemoryRouter>
  );

describe('ServicePageHeader', () => {
  it('says the connection state in words, with a dot in the tone that matches', () => {
    const cases = [
      [true, 'Example Store connected', 'ok'],
      [false, 'Example Store disconnected', 'bad'],
      ['unknown', 'Example Store status unknown', 'warn'],
      ['checking', 'Checking Example Store…', 'neutral'],
    ];
    for (const [connected, words, tone] of cases) {
      const { unmount } = renderHeader(connected);
      const line = screen.getByText(words);
      expect(line, words).toHaveAttribute('data-tone', tone);
      const dot = line.querySelector('span');
      expect(dot, words).toHaveClass(toneClasses(tone).dot);
      // The dot repeats the words, so a screen reader skips it.
      expect(dot, words).toHaveAttribute('aria-hidden', 'true');
      unmount();
    }
  });

  it('draws the pill in grey, whatever the service', () => {
    renderHeader(true);
    const pill = screen.getByText('Powered by Example Store');
    expect(pill).toHaveClass('border-border', 'text-muted-foreground');
  });
});
