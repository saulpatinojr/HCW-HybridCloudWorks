/**
 * The outputs panel. What must hold: it lists each place's records with a
 * link, a place that was not read is named and never looks empty, the
 * checklist says what is missing, and an older server or a failure leaves the
 * page usable with a sentence of its own.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const {
  default: PieceOutputsPanel,
  CHECKLIST_HEADING,
  NOTHING_MADE,
  PANEL_HEADING,
  READ_FAILED,
} = await import('./PieceOutputsPanel');
const { OUTPUTS_NOT_YET } = await import('./OutputList');

const empty = (id) => ({ id, read: true, rows: [], more: false });
const POST = {
  id: 'post-1',
  title: 'Example post',
  status: 'scheduled',
  date: '2027-01-05T09:00:00Z',
};
const answer = (sources, checklist = []) => ({ success: true, sources, checklist });

beforeEach(() => {
  getJSON.mockReset();
});

describe('PieceOutputsPanel', () => {
  it('lists the records of each place that has any, with its status, day and link', async () => {
    getJSON.mockResolvedValue(
      answer([
        { id: 'social', read: true, rows: [POST], more: false },
        empty('newsletter'),
        {
          id: 'pieces',
          read: true,
          more: true,
          rows: [{ id: 'p-2', title: '', contentStatus: 'drafting' }],
        },
        { id: 'older', read: true, more: false, rows: [{ id: 'old-1', title: 'Older one' }] },
      ])
    );
    render(<PieceOutputsPanel contentId="piece-1" />);
    const posts = within(await screen.findByRole('list', { name: 'Social posts' }));
    expect(posts.getByRole('link', { name: 'Example post' })).toHaveAttribute(
      'href',
      '/admin/social-hub?tab=queue'
    );
    expect(posts.getByText('Scheduled')).toBeInTheDocument();
    expect(posts.getByText('2027-01-05')).toBeInTheDocument();
    expect(screen.getByText('Pieces that name this one (1+)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'p-2' })).toBeInTheDocument();
    // No page shows an older record, so it is not a link.
    expect(screen.queryByRole('link', { name: 'Older one' })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Newsletters' })).toBeNull();
    expect(screen.getByRole('region', { name: PANEL_HEADING })).toBeInTheDocument();
  });

  it('names a place that was not read, and does not say nothing was made', async () => {
    getJSON.mockResolvedValue(answer([{ id: 'social', read: false }, empty('newsletter')]));
    render(<PieceOutputsPanel contentId="piece-1" />);
    expect(await screen.findByText('Not read: Social posts.')).toBeInTheDocument();
    expect(screen.queryByText(NOTHING_MADE)).toBeNull();
  });

  it('says nothing was made only when every place was read', async () => {
    getJSON.mockResolvedValue(answer([empty('social'), empty('newsletter')]));
    render(<PieceOutputsPanel contentId="piece-1" />);
    expect(await screen.findByText(NOTHING_MADE)).toBeInTheDocument();
  });

  it('shows what is done, missing and not known, and links what another page does', async () => {
    getJSON.mockResolvedValue(
      answer(
        [],
        [
          { id: 'cover', state: 'done' },
          { id: 'summary', state: 'missing' },
          { id: 'social', state: 'missing' },
          { id: 'newsletter', state: 'unknown' },
        ]
      )
    );
    render(<PieceOutputsPanel contentId="piece-1" />);
    const lines = within(await screen.findByRole('list', { name: CHECKLIST_HEADING }));
    expect(lines.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Cover imageDone',
      'SummaryMissing',
      'Social postMissing',
      'NewsletterNot read',
    ]);
    expect(lines.getAllByRole('link')).toHaveLength(1);
    expect(lines.getByRole('link', { name: 'Social post' })).toHaveAttribute(
      'href',
      '/admin/social-hub?tab=compose&contentId=piece-1'
    );
  });

  it('says the list is not available yet on an older server', async () => {
    getJSON.mockRejectedValue(
      Object.assign(new Error('cms/content/piece-1/outputs failed with HTTP 404. Try again.'), {
        status: 404,
      })
    );
    render(<PieceOutputsPanel contentId="piece-1" />);
    expect(await screen.findByText(OUTPUTS_NOT_YET)).toBeInTheDocument();
    expect(OUTPUTS_NOT_YET).toBe('This list needs the next server update.');
  });

  it('says a failed read failed, without the error’s own text', async () => {
    getJSON.mockRejectedValue(new Error('example server text'));
    render(<PieceOutputsPanel contentId="piece-1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(READ_FAILED);
    expect(screen.queryByText(/example server text/)).toBeNull();
  });

  it('reads again after the piece is saved, and reads nothing without a piece', async () => {
    getJSON.mockResolvedValue(answer([empty('social')]));
    const { rerender } = render(<PieceOutputsPanel contentId={undefined} />);
    expect(getJSON).not.toHaveBeenCalled();
    rerender(<PieceOutputsPanel contentId="piece-1" revision="1" />);
    await screen.findByText(NOTHING_MADE);
    rerender(<PieceOutputsPanel contentId="piece-1" revision="2" />);
    await screen.findByText(NOTHING_MADE);
    expect(getJSON).toHaveBeenCalledTimes(2);
  });
});
