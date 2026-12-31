/**
 * The two ways out of the archive (AP-F13, #937): Restore to live is the
 * publisher's transition back to `published`, and Delete permanently is the
 * one irreversible action, so it alone asks first. Either way the row leaves
 * the board without a refetch, and a refusal is shown beside the rows. A
 * delete names the status the row was read in, so a page restored elsewhere
 * meanwhile is refused and kept; a restore asks the page for a fresh live
 * list.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import ArchiveBoard from './ArchiveBoard';
import { AdminRoleProvider } from '@/hooks/useAdminRole';

const postJSON = vi.fn();
// What still points at a page about to be deleted (shared/piece-outputs).
const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  getJSON: (...args) => getJSON(...args),
}));

/** An archived row, numbered, in the shape the Editor's list route returns it. */
const archived = (n) => ({
  id: `a${n}`,
  title: `Archived ${n}`,
  type: 'blog',
  contentStatus: 'archived',
  Live: false,
  'Cloud Provider': 'Azure',
  archivedAt: '2026-10-15T10:00:00.000Z',
});

/**
 * The board, opened, for a publisher unless `role` says otherwise: both
 * ways out of the archive are a publisher's (AP-F4, #928).
 */
function renderOpen(items = [archived(1), archived(2)], { onRestored, role = 'publisher' } = {}) {
  render(
    <AdminRoleProvider value={role}>
      <ArchiveBoard archivedList={items} loading={false} onRestored={onRestored} />
    </AdminRoleProvider>
  );
  fireEvent.click(screen.getByRole('button', { name: /^Archive \(/ }));
}

/** The error authedFetch throws for a refusal: the server's sentence, its status and code. */
const refusal = (status, message, code) => Object.assign(new Error(message), { status, code });

/**
 * The row a title sits in, found by the row's own name. It used to be found
 * by its corner class, which the shared card also carries outside the admin
 * shell, so a class lookup can land on the whole card (#2054).
 */
const rowOf = (title) => screen.getByText(title).closest('[data-testid="archive-row"]');

beforeEach(() => {
  postJSON.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('ArchiveBoard', () => {
  // The button that opens the board says whether it is open, as the
  // Hotlinked images and Slug toggles on the same Page do (#2064).
  it('says on its open and close button whether the board is open', () => {
    render(
      <AdminRoleProvider value="publisher">
        <ArchiveBoard archivedList={[archived(1)]} loading={false} />
      </AdminRoleProvider>
    );
    const toggle = screen.getByRole('button', { name: /^Archive \(/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('lists the archived rows, each with Restore to live and Delete permanently', () => {
    renderOpen();
    expect(screen.getByRole('heading', { name: 'Archive (2)' })).toBeInTheDocument();
    const row = rowOf('Archived 1');
    expect(within(row).getByRole('button', { name: 'Restore to live' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Delete permanently' })).toBeInTheDocument();
  });

  it('says what the archive is and what its two buttons do, before the first row', () => {
    renderOpen();
    const sentence = screen.getByText(
      'Pages you took off your site and kept. Restore to live puts one back as it was. Delete permanently removes it for good. Sorted by Archived date, newest first.'
    );
    for (const name of ['Restore to live', 'Delete permanently']) {
      const button = within(rowOf('Archived 1')).getByRole('button', { name });
      expect(
        sentence.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
        name
      ).toBeTruthy();
    }
  });

  /**
   * The board's order, its arrow and its words agree (#2064). It used to open
   * with the oldest page on top under an arrow that pointed down, and neither
   * the "Sorted by" line nor the sort button said which way it ran.
   */
  describe('the sort', () => {
    /** A made-up archived page with its own dates and technology. */
    const page = (id, archivedAt, publishedAt, provider) => ({
      ...archived(id),
      title: `Page ${id}`,
      archivedAt,
      blogPublishedAt: publishedAt,
      'Cloud Provider': provider,
    });
    // Given oldest first, so a board that only keeps the order it was handed
    // does not pass by accident.
    const PAGES = [
      page('old', '2026-10-01T10:00:00.000Z', '2026-09-20T10:00:00.000Z', 'AWS'),
      page('mid', '2026-10-10T10:00:00.000Z', '2026-09-01T10:00:00.000Z', 'GCP'),
      page('new', '2026-10-20T10:00:00.000Z', '2026-09-10T10:00:00.000Z', 'Azure'),
    ];
    /** The row titles as drawn, top to bottom. */
    const titles = () =>
      screen
        .getAllByTestId('archive-row')
        .map((row) => within(row).getByText(/^Page /).textContent);

    it('opens with the newest archived page on top, and says so', () => {
      renderOpen(PAGES);
      expect(titles()).toEqual(['Page new', 'Page mid', 'Page old']);
      expect(screen.getByText(/Sorted by Archived date, newest first\./)).toBeInTheDocument();
      // The arrow is a picture, so the active button's name carries the
      // direction for a screen reader.
      expect(
        screen.getByRole('button', { name: 'Archived date, newest first' })
      ).toBeInTheDocument();
    });

    it('turns round when the same sort is pressed again, and the words follow', () => {
      renderOpen(PAGES);
      fireEvent.click(screen.getByRole('button', { name: 'Archived date, newest first' }));
      expect(titles()).toEqual(['Page old', 'Page mid', 'Page new']);
      expect(screen.getByText(/Sorted by Archived date, oldest first\./)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Archived date, oldest first' })
      ).toBeInTheDocument();
    });

    it('starts Published date newest first, and names only the active sort’s direction', () => {
      renderOpen(PAGES);
      fireEvent.click(screen.getByRole('button', { name: 'Published date' }));
      expect(titles()).toEqual(['Page old', 'Page new', 'Page mid']);
      expect(screen.getByText(/Sorted by Published date, newest first\./)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Published date, newest first' })
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Archived date' })).toBeInTheDocument();
    });

    // A name opens A to Z, as a list of names is read; it opened Z to A
    // before, because every new sort started on `desc` (#2064).
    it('starts Technology A to Z, and turns round to Z to A, in the order it draws', () => {
      renderOpen(PAGES);
      fireEvent.click(screen.getByRole('button', { name: 'Technology' }));
      expect(titles()).toEqual(['Page old', 'Page new', 'Page mid']);
      expect(screen.getByText(/Sorted by Technology, A to Z\./)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Technology, A to Z' }));
      expect(titles()).toEqual(['Page mid', 'Page new', 'Page old']);
      expect(screen.getByText(/Sorted by Technology, Z to A\./)).toBeInTheDocument();
    });
  });

  it('Restore to live is the transition back to published, and the row leaves', async () => {
    postJSON.mockResolvedValue({ success: true, from: 'archived', to: 'published' });
    renderOpen();

    fireEvent.click(within(rowOf('Archived 1')).getByRole('button', { name: 'Restore to live' }));

    await waitFor(() => expect(screen.queryByText('Archived 1')).not.toBeInTheDocument());
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(postJSON).toHaveBeenCalledWith(
      'transitionContentStatus',
      expect.objectContaining({ contentId: 'a1', newStatus: 'published', markLive: true })
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Archived 2')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Archive (1)' })).toBeInTheDocument();
  });

  it('Delete permanently lists what still points at the page, and Cancel deletes nothing', async () => {
    getJSON.mockResolvedValue({
      sources: [
        {
          id: 'social',
          read: true,
          rows: [{ id: 'p', title: 'Example post', status: 'scheduled' }],
        },
      ],
    });
    renderOpen();
    expect(getJSON).not.toHaveBeenCalled();
    fireEvent.click(
      within(rowOf('Archived 2')).getByRole('button', { name: 'Delete permanently' })
    );
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Example post')).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith('cms/content/a2/outputs');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('Delete permanently asks first, then removes the record through deleteContentItem', async () => {
    postJSON.mockResolvedValue({ success: true });
    renderOpen();

    fireEvent.click(
      within(rowOf('Archived 2')).getByRole('button', { name: 'Delete permanently' })
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Delete this page permanently?');
    expect(postJSON).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));

    await waitFor(() => expect(screen.queryByText('Archived 2')).not.toBeInTheDocument());
    expect(postJSON).toHaveBeenCalledTimes(1);
    // Only while it is still archived: the status the row was read in.
    expect(postJSON).toHaveBeenCalledWith('deleteContentItem', {
      contentId: 'a2',
      expectedStatus: 'archived',
    });
    expect(screen.getByText('Archived 1')).toBeInTheDocument();
  });

  it('keeps the row and shows the conflict when the page was restored elsewhere since the board loaded', async () => {
    const said =
      'This item is published now, not archived, and was not deleted; reload to see where it is.';
    postJSON.mockRejectedValue(refusal(409, said, 'STATUS_CHANGED'));
    renderOpen();

    fireEvent.click(
      within(rowOf('Archived 2')).getByRole('button', { name: 'Delete permanently' })
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(said);
    expect(screen.getByRole('alert')).not.toHaveTextContent('Delete failed');
    expect(screen.getByText('Archived 2')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Archive (2)' })).toBeInTheDocument();
  });

  it('asks the page to read the live list again after a restore, and only after one that landed', async () => {
    const onRestored = vi.fn();
    postJSON.mockRejectedValueOnce(new Error('HTTP 403'));
    renderOpen(undefined, { onRestored });

    fireEvent.click(within(rowOf('Archived 1')).getByRole('button', { name: 'Restore to live' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Restore failed: HTTP 403');
    expect(onRestored).not.toHaveBeenCalled();

    postJSON.mockResolvedValueOnce({ success: true, from: 'archived', to: 'published' });
    fireEvent.click(within(rowOf('Archived 1')).getByRole('button', { name: 'Restore to live' }));
    await waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1));
    expect(onRestored).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }));
  });

  it('cancelling the confirm deletes nothing', async () => {
    renderOpen();
    fireEvent.click(
      within(rowOf('Archived 1')).getByRole('button', { name: 'Delete permanently' })
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(postJSON).not.toHaveBeenCalled();
    expect(screen.getByText('Archived 1')).toBeInTheDocument();
  });

  it('below publisher, says once why both ways out are unavailable, and a click sends nothing', () => {
    renderOpen([archived(1)], { role: 'editor' });
    const row = rowOf('Archived 1');
    const reason = within(row).getByText(
      'Restoring or deleting an archived page needs the publisher role.'
    );
    for (const name of ['Restore to live', 'Delete permanently']) {
      const button = within(row).getByRole('button', { name });
      expect(button, name).toHaveAttribute('aria-disabled', 'true');
      expect(button, name).toHaveAttribute('aria-describedby', reason.id);
      fireEvent.click(button);
    }
    expect(postJSON).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the row and shows the refusal when the API says no', async () => {
    postJSON.mockRejectedValue(new Error('HTTP 403'));
    renderOpen();

    fireEvent.click(within(rowOf('Archived 1')).getByRole('button', { name: 'Restore to live' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Restore failed: HTTP 403');
    expect(screen.getByText('Archived 1')).toBeInTheDocument();
  });
});
