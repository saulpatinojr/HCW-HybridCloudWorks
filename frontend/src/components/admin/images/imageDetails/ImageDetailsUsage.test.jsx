/**
 * The "Used by" list: a page opens, a record the gallery does not manage
 * (an older record, or a newsletter, book, certification, talk or setting
 * that stored the picture, #2077) is named and cannot be opened.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ImageDetailsUsage } from './ImageDetailsUsage';

describe('ImageDetailsUsage', () => {
  it('names a kept record without a button, and keeps a page openable', () => {
    const usedBy = [
      { id: 'p1', title: 'Example Page', field: 'heroImageUrl', status: '' },
      {
        id: 'other-record/book-cover',
        title: 'A book cover',
        field: 'not changed',
        otherRecord: true,
      },
      { id: 'older-record', title: 'An older record', field: 'older record', olderRecord: true },
    ];
    render(
      <ImageDetailsUsage usage={{ usedBy }} usageError="" usedBy={usedBy} onOpenContent={vi.fn()} />
    );
    expect(screen.getByRole('button', { name: 'Example Page' })).toBeTruthy();
    expect(screen.getByText('A book cover')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'A book cover' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'An older record' })).toBeNull();
  });

  it('says "more than" beside the heading when the server listed only some pages (#2030)', () => {
    const usedBy = [{ id: 'p1', title: 'Example Page', field: 'heroImageUrl', status: '' }];
    render(
      <ImageDetailsUsage
        usage={{ usedBy, usageMoreThan: 100 }}
        usageError=""
        usedBy={usedBy}
        onOpenContent={vi.fn()}
      />
    );
    expect(screen.getByRole('heading', { name: 'Used by (more than 100)' })).toBeTruthy();
  });
});
