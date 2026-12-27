/** The logo: its two colours are tokens, and it says its name only when asked. */
import React from 'react';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import BrandLogo from './BrandLogo';

const ROOT = process.cwd();
const HTML = readFileSync(join(ROOT, 'index.html'), 'utf8');
const FILES = {
  'favicon.svg': readFileSync(join(ROOT, 'public', 'favicon.svg'), 'utf8'),
  'icons/hcw/symbol.svg': readFileSync(join(ROOT, 'public', 'icons', 'hcw', 'symbol.svg'), 'utf8'),
};

/** Every drawing instruction in an SVG, in order, without its colours. */
const shapes = (svg) =>
  [...svg.matchAll(/<(?:path|rect|circle)\b[^>]*>/g)]
    .map(([tag]) =>
      tag
        .match(/\b(?:d|x|y|width|height|rx|cx|cy|r)="[^"]*"/g)
        .sort()
        .join(' ')
    )
    .sort();

describe('BrandLogo', () => {
  it('takes its colours from the two logo tokens, so a provider page draws it in one colour', () => {
    const { container } = render(<BrandLogo />);
    const fills = [...container.querySelectorAll('[fill]')].map((el) => el.getAttribute('fill'));
    expect([...new Set(fills)].sort()).toEqual(['var(--logo-cloud)', 'var(--logo-data)']);
  });

  it('is hidden from a screen reader unless it is given a name', () => {
    const { rerender } = render(<BrandLogo />);
    expect(screen.queryByRole('img')).toBeNull();
    rerender(<BrandLogo title="Hybrid Cloud Works" />);
    expect(screen.getByRole('img', { name: 'Hybrid Cloud Works' })).toBeInTheDocument();
  });

  it.each([
    ['the full drawing', false, 'icons/hcw/symbol.svg'],
    ['the small drawing', true, 'favicon.svg'],
  ])('draws %s exactly as its file does', (_, small, file) => {
    const { container } = render(<BrandLogo small={small} />);
    expect(shapes(container.innerHTML)).toEqual(shapes(FILES[file]));
  });

  it('has a file behind every icon the page head names', () => {
    const icons = [...HTML.matchAll(/<link rel="(?:apple-touch-)?icon"[^>]*href="([^"]+)"/g)];
    expect(icons.map(([, href]) => href)).toEqual([
      '/icons/hcw/favicon-48.png',
      '/favicon.svg',
      '/icons/hcw/apple-touch-icon.png',
    ]);
    expect(existsSync(join(ROOT, 'public', 'icons', 'hcw', 'favicon-48.png'))).toBe(true);
    expect(existsSync(join(ROOT, 'public', 'icons', 'hcw', 'apple-touch-icon.png'))).toBe(true);
  });
});
