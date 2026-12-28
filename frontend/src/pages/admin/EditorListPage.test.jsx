/**
 * The Editor list's two honest states (AP-F6, #930).
 *
 * The three reads behind the page ignored their hooks' errors, so a 401 or a
 * 5xx rendered as "No items match your filters"; and each read asks for the
 * server's maximum, so a board past that length was cut without a word and the
 * search ran over the part that arrived. These tests pin the error state with
 * its retry and the banner a cut board carries.
 *
 * The banner reads only how long each board came back, so the tests at the
 * limit stand a bare element in for each live row (#1194): five hundred real
 * rows in jsdom ran past the 5 s timeout in a loaded full run. They still go
 * through the real reads, counts and banner; only the row's own markup is
 * skipped, and every other test renders the real row.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import EditorListPage, { LIST_PAGE } from './EditorListPage';

const getJSON = vi.fn();

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal()),
  getJSON: (...args) => getJSON(...args),
}));

vi.mock('@/hooks/useAuthReady', () => ({
  useAuthReady: () => ({ authReady: true }),
}));

const transition = vi.fn();
const recall = vi.fn();

vi.mock('./queue/useContentTransitions', () => ({
  useContentTransitions: () => ({
    loading: {},
    errors: {},
    recall: (...args) => recall(...args),
    transition: (...args) => transition(...args),
  }),
}));

// The real row unless a test sets `rows.standIn`; beforeEach puts it back.
const rows = vi.hoisted(() => ({ standIn: false }));

vi.mock('./editor-list/LiveItemRow', async (importOriginal) => {
  const { default: LiveItemRow } = await importOriginal();
  return {
    /** The real row, or a bare element when a test sets `rows.standIn` (#1194). */
    default: (props) =>
      rows.standIn ? <div data-testid="live-item-row" /> : <LiveItemRow {...props} />,
  };
});

/** One live content record, in the shape the list route returns. */
const liveItem = (n) => ({
  id: `live-${n}`,
  title: `Live item ${n}`,
  Live: true,
  contentStatus: 'published',
  blogPublishedAt: '2026-10-01T00:00:00.000Z',
  'Cloud Provider': 'Azure',
});

/** A getJSON that answers the live board with the given items and the others with nothing. */
const answerWith = (liveItems) => (path) =>
  Promise.resolve({ items: path.includes('live=true') ? liveItems : [] });

/** Render the page inside a router, as the admin shell does. */
function renderPage() {
  return render(
    <MemoryRouter>
      <EditorListPage />
    </MemoryRouter>
  );
}

describe('EditorListPage', () => {
  beforeEach(() => {
    rows.standIn = false;
    getJSON.mockReset();
    transition.mockReset();
    recall.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('shows the read failure with a way to try again, not an empty board', async () => {
    getJSON.mockRejectedValue(new Error('401 Unauthorized'));
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Your articles could not be read');
    expect(alert).toHaveTextContent('401 Unauthorized');
    expect(screen.queryByText(/No articles match/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No articles yet/)).not.toBeInTheDocument();
    const liveReads = () =>
      getJSON.mock.calls.filter(([path]) => path.includes('live=true')).length;
    await waitFor(() => expect(liveReads()).toBe(1));

    // Try again re-reads all three boards; with the backend back, the list renders.
    getJSON.mockImplementation(answerWith([liveItem(1)]));
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Live item 1')).toBeInTheDocument();
    expect(liveReads()).toBe(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says when a board came back cut at the server limit', async () => {
    rows.standIn = true;
    getJSON.mockImplementation(
      answerWith(Array.from({ length: LIST_PAGE }, (_, n) => liveItem(n)))
    );
    renderPage();

    const banner = (await screen.findByText(/^Only the first/)).closest('[role="status"]');
    expect(banner).toHaveTextContent(`Only the first ${LIST_PAGE} of a kind are read`);
    expect(getJSON).toHaveBeenCalledWith(expect.stringContaining(`limit=${LIST_PAGE}`));
    expect(screen.getAllByTestId('live-item-row')).toHaveLength(LIST_PAGE);
  });

  it('carries no banner for a board one short of the limit', async () => {
    rows.standIn = true;
    getJSON.mockImplementation(
      answerWith(Array.from({ length: LIST_PAGE - 1 }, (_, n) => liveItem(n)))
    );
    renderPage();

    expect(await screen.findAllByTestId('live-item-row')).toHaveLength(LIST_PAGE - 1);
    expect(screen.queryByText(/items of a board are shown/)).not.toBeInTheDocument();
  });

  it('carries no banner for a board under the limit', async () => {
    getJSON.mockImplementation(answerWith([liveItem(1), liveItem(2)]));
    renderPage();

    expect(await screen.findByText('Live item 1')).toBeInTheDocument();
    expect(screen.queryByText(/items of a board are shown/)).not.toBeInTheDocument();
  });

  /**
   * Unpublish on a live row (#2064). The confirm step used to say the piece
   * "returns to the Publish queue". It goes back to the Inspected stage and
   * the screen moves to the Review queue, and the confirm step now says so.
   */
  describe('Unpublish on a live row', () => {
    /** The page for someone signed in with `role`, with a stand-in Review queue to land on. */
    function renderWithQueue(role) {
      return render(
        <MemoryRouter initialEntries={['/admin/editor']}>
          <AdminRoleProvider value={role}>
            <Routes>
              <Route path="/admin/editor" element={<EditorListPage />} />
              <Route path="/admin/review-queue" element={<p>The Review queue page</p>} />
            </Routes>
          </AdminRoleProvider>
        </MemoryRouter>
      );
    }

    it('says where the piece goes before it is unpublished, and then goes there', async () => {
      getJSON.mockImplementation(answerWith([liveItem(1)]));
      recall.mockResolvedValue({ success: true });
      renderWithQueue('publisher');

      fireEvent.click(await screen.findByRole('button', { name: 'Unpublish' }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Unpublish this article?');
      expect(dialog).toHaveTextContent(
        'This takes it off the live site and moves it back to the Inspected stage. You are then taken to the Review queue, where it can be sent to Publish again or rejected. A saved copy of the page can still be read until the site is next rebuilt from the daily list of published pages. To clear it sooner, run the Publish Content Manifest workflow in GitHub Actions; the site is rebuilt within about ten minutes.'
      );
      expect(dialog).not.toHaveTextContent(/Publish queue/i);
      expect(recall).not.toHaveBeenCalled();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Unpublish' }));
      // What the words promised: the recall is asked for, and the Review
      // Queue opens.
      expect(await screen.findByText('The Review queue page')).toBeInTheDocument();
      expect(recall).toHaveBeenCalledTimes(1);
      expect(recall).toHaveBeenCalledWith(
        'live-1',
        // A failure is named after the button: "Unpublish failed", not
        // "Recall failed" (#2064).
        expect.objectContaining({ currentStatus: 'published', label: 'Unpublish' })
      );
    });

    /**
     * A row can be live while its stage is Editing. The server refuses both
     * Unpublish and Archive from there for every role, so the row switches
     * them off and says why, before any confirm step (#2064).
     */
    it('switches off Unpublish and Archive on a live row in a stage the server refuses, and says why', async () => {
      getJSON.mockImplementation(answerWith([{ ...liveItem(1), contentStatus: 'editing' }]));
      renderWithQueue('publisher');

      const reason = await screen.findByText(
        'Unpublish needs a published or approved page, and Archive a published or rejected one; this one is Editing. Press Edit to move it on first.'
      );
      for (const name of ['Unpublish', 'Archive']) {
        const button = screen.getByRole('button', { name });
        expect(button, name).toBeDisabled();
        expect(button, name).toHaveAttribute('aria-describedby', reason.id);
        fireEvent.click(button);
      }
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(recall).not.toHaveBeenCalled();
      expect(transition).not.toHaveBeenCalled();
    });

    it('offers Unpublish on an approved live row and says only Archive is unavailable', async () => {
      getJSON.mockImplementation(answerWith([{ ...liveItem(1), contentStatus: 'approved' }]));
      renderWithQueue('publisher');

      expect(
        await screen.findByText('Archive needs a published or rejected page; this one is Approved.')
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Unpublish' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Archive' })).toBeDisabled();
    });

    it('as editor, a press on Unpublish or Archive opens no confirm step and asks for nothing', async () => {
      getJSON.mockImplementation(answerWith([liveItem(1)]));
      renderWithQueue('editor');

      const reason = await screen.findByText(
        'Taking a page off the site needs the publisher role.'
      );
      for (const name of ['Unpublish', 'Archive']) {
        const button = screen.getByRole('button', { name });
        expect(button, name).toHaveAttribute('aria-describedby', reason.id);
        fireEvent.click(button);
      }
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(recall).not.toHaveBeenCalled();
      expect(transition).not.toHaveBeenCalled();
    });
  });

  /**
   * Archive on a live row (#2064). The row stayed on the live board until a
   * reload, so a second press got the server's "Invalid transition". Both
   * lists are read again after the archive, and the row moves across.
   */
  it('reads the live and archived lists again after an Archive, and the row moves to the Archive board', async () => {
    let live = [liveItem(1)];
    let archived = [];
    getJSON.mockImplementation((path) => {
      if (path.includes('live=true')) return Promise.resolve({ items: live });
      return Promise.resolve({ items: path.includes('archived') ? archived : [] });
    });
    const reads = (part) => getJSON.mock.calls.filter(([path]) => path.includes(part)).length;
    render(
      <MemoryRouter>
        <AdminRoleProvider value="publisher">
          <EditorListPage />
        </AdminRoleProvider>
      </MemoryRouter>
    );
    expect(await screen.findByText('Live item 1')).toBeInTheDocument();
    expect(reads('live=true')).toBe(1);
    expect(reads('status=archived')).toBe(1);

    transition.mockResolvedValueOnce({ success: true, from: 'published', to: 'archived' });
    live = [];
    archived = [{ ...liveItem(1), Live: false, contentStatus: 'archived' }];
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).not.toHaveTextContent(/publish queue/i);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    await waitFor(() => expect(reads('live=true')).toBe(2));
    expect(reads('status=archived')).toBe(2);
    expect(transition).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'live-1' }),
      'archived',
      expect.objectContaining({ markLive: false })
    );
    expect(await screen.findByRole('heading', { name: 'Archive (1)' })).toBeInTheDocument();
  });

  it('keeps the lists as they are when the Archive is refused', async () => {
    getJSON.mockImplementation(answerWith([liveItem(1)]));
    const liveReads = () =>
      getJSON.mock.calls.filter(([path]) => path.includes('live=true')).length;
    render(
      <MemoryRouter>
        <AdminRoleProvider value="publisher">
          <EditorListPage />
        </AdminRoleProvider>
      </MemoryRouter>
    );
    expect(await screen.findByText('Live item 1')).toBeInTheDocument();

    transition.mockResolvedValueOnce(null);
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Archive' })
    );

    await waitFor(() => expect(transition).toHaveBeenCalledTimes(1));
    expect(liveReads()).toBe(1);
  });

  /**
   * Restore on the Archive board puts a page back on the site (AP-F13,
   * #937). The board drops its row, and the live board read before the
   * restore is read again, so the page appears there without a reload.
   */
  it('reads the live list again after a restore on the Archive board, and shows the page there', async () => {
    const restored = {
      id: 'arch-1',
      title: 'Brought back',
      contentStatus: 'archived',
      Live: false,
      'Cloud Provider': 'Azure',
      archivedAt: '2026-10-15T10:00:00.000Z',
    };
    let live = [liveItem(1)];
    /**
     * What the list route answers for a path: the live list, the archived list
     * with the restored row, or nothing.
     */
    const board = (path) => {
      if (path.includes('live=true')) return live;
      return path.includes('archived') ? [restored] : [];
    };
    getJSON.mockImplementation((path) => Promise.resolve({ items: board(path) }));
    /** How many times the page has read the live list, so a restore's re-read can be counted. */
    const liveReads = () =>
      getJSON.mock.calls.filter(([path]) => path.includes('live=true')).length;
    renderPage();
    expect(await screen.findByText('Live item 1')).toBeInTheDocument();
    expect(liveReads()).toBe(1);

    transition.mockResolvedValueOnce({ success: true, from: 'archived', to: 'published' });
    live = [liveItem(1), { ...restored, contentStatus: 'published', Live: true }];
    fireEvent.click(screen.getByRole('button', { name: /^Archive \(1\)/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore to live' }));

    await waitFor(() => expect(liveReads()).toBe(2));
    expect(transition).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'arch-1' }),
      'published',
      expect.objectContaining({ markLive: true })
    );
    expect(await screen.findByText('Brought back')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Archive (0)' })).toBeInTheDocument();
  });
});
