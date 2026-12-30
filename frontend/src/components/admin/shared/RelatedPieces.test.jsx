/**
 * RelatedPieces, the live pieces that say they cover one record. What must
 * hold: the pieces are links to their pages; an empty list says so; a
 * server that does not know the question is told apart and never shown as
 * every live piece; and a failed read is a sentence of this page's own.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const {
  default: RelatedPieces,
  RELATED_EMPTY,
  RELATED_HEADING,
  RELATED_NOT_YET,
} = await import('./RelatedPieces');

const TALK = { source: 'speaking', id: 'talk-1' };
const ROWS = [
  { id: 'piece-1', title: 'Example recap', date: '2026-03-09', url: 'https://example.com/recap' },
  { id: 'piece-2', title: '', date: null, url: null },
];

beforeEach(() => {
  getJSON.mockReset();
});

describe('RelatedPieces', () => {
  it('lists the pieces, each a link to its page when it has one', async () => {
    getJSON.mockResolvedValue({ rows: ROWS, relatedTo: TALK });
    render(<RelatedPieces {...TALK} intro="Example intro." />);
    const list = within(await screen.findByTestId('related-pieces'));
    expect(list.getByRole('link', { name: 'Example recap' })).toHaveAttribute('href', ROWS[0].url);
    expect(list.getByText('2026-03-09')).toBeInTheDocument();
    // A piece with no title is named by its id, and one with no page is not a link.
    expect(list.getByText('piece-2')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: RELATED_HEADING })).toHaveTextContent(
      'Example intro.'
    );
  });

  it('says so when no live piece names the record, in the Page’s own words when given', async () => {
    getJSON.mockResolvedValue({ rows: [], relatedTo: TALK });
    const { unmount } = render(<RelatedPieces {...TALK} />);
    expect(await screen.findByText(RELATED_EMPTY)).toBeInTheDocument();
    unmount();
    render(<RelatedPieces {...TALK} emptyText="No live piece names this talk yet." />);
    expect(await screen.findByText('No live piece names this talk yet.')).toBeInTheDocument();
  });

  it('never shows an older server’s whole list as if each piece named the record', async () => {
    getJSON.mockResolvedValue({ rows: ROWS, total: 2, technologies: [] });
    render(<RelatedPieces {...TALK} />);
    expect(await screen.findByText(RELATED_NOT_YET)).toBeInTheDocument();
    expect(screen.queryByText('Example recap')).toBeNull();
  });

  it('says a failed read failed, without the error’s own text', async () => {
    getJSON.mockRejectedValue(new Error('example server text'));
    render(<RelatedPieces {...TALK} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not read the live pieces/);
    expect(screen.queryByText(/example server text/)).toBeNull();
  });

  // `id` is the record's id. A record not saved yet has none: '', undefined or null.
  it.each([[''], [undefined], [null]])('reads nothing without a record to ask about (%j)', (id) => {
    render(<RelatedPieces source="speaking" id={id} />);
    expect(getJSON).not.toHaveBeenCalled();
  });
});
