/**
 * A stored file's row links only to a web address or a path on this site
 * (#2061), the rule the server holds a file's address to. An entry saved
 * before that rule shows its name with no link.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { storedFileHref } from './storedFileHref';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));
const { FilesSection } = await import('./WorkspaceSections');

const ODD = [
  'javascript:alert(1)',
  'mailto:someone@example.com',
  'slides.pdf',
  'ftp://example.com/a',
  '//example.com/a',
  '/\\example.com/a',
  '#top',
  '?x=1',
  '',
  null,
];

describe('storedFileHref', () => {
  it('answers a web address or a path on this site as it is', () => {
    for (const url of [
      'https://example.com/slides.pdf',
      'http://example.com/slides.pdf',
      '/api/public/media/speakerevents/ambassador/a.pdf',
    ]) {
      expect(storedFileHref(url)).toBe(url);
    }
  });

  it('answers nothing for any other address', () => {
    for (const url of ODD) expect(storedFileHref(url), String(url)).toBeUndefined();
  });
});

describe("the files section's rows", () => {
  const draw = (files) =>
    render(
      <FilesSection
        application={{ id: 'application-1', files }}
        files={{ uploading: false, upload: vi.fn(), removeFile: vi.fn(), download: vi.fn() }}
        form={{ links: [], badgeImageUrl: '' }}
        set={() => () => {}}
        busy={false}
        technology={[]}
      />
    );

  it('links a file stored at a web address or a site path', () => {
    draw([
      { name: 'Slides', url: 'https://example.com/slides.pdf' },
      { name: 'Badge', url: '/api/public/media/speakerevents/ambassador/badge.png' },
    ]);
    expect(screen.getByRole('link', { name: 'Slides' })).toHaveAttribute(
      'href',
      'https://example.com/slides.pdf'
    );
    expect(screen.getByRole('link', { name: 'Badge' })).toHaveAttribute(
      'href',
      '/api/public/media/speakerevents/ambassador/badge.png'
    );
  });

  it('draws the name with no link for any other address', () => {
    draw(ODD.filter(Boolean).map((url, i) => ({ name: `Odd file ${i}`, url })));
    for (let i = 0; i < ODD.filter(Boolean).length; i += 1) {
      expect(screen.getByText(`Odd file ${i}`)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: `Odd file ${i}` })).toBeNull();
    }
  });
});
