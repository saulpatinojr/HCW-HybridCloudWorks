/**
 * Honest error state, retry, and 500-item truncation banner for LivePagesPage
 * (AP-F6, #930); and the row's Archive, which asks nothing before it acts
 * because the toast it raises carries Undo (AP-F13, #937;
 * livePages/useLivePageArchive.test.jsx has the flow itself).
 *
 * The banner reads only how many records came back, so the tests at the limit
 * stand a bare element in for each row (#1194): five hundred real rows in
 * jsdom ran past the 5 s timeout in a loaded full run. They still go through
 * the real read, count and banner; only the row's own markup is skipped, and
 * every other test renders the real row.
 */
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import LivePagesPage from './LivePagesPage';
import { PUBLIC_PIECES_OLD_SERVER_QUERIES, PUBLIC_PIECES_QUERY } from '@/lib/publicPieces';
import { AdminRoleProvider } from '@/hooks/useAdminRole';

const getJSON = vi.fn();
const fetchPublicContentList = vi.fn();
const archiveLivePage = vi.fn();

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal()),
  getJSON: (...args) => getJSON(...args),
  fetchPublicContentList: (...args) => fetchPublicContentList(...args),
}));

// The legacy list is read through the public API module. (The stand-in on
// '@/lib/api' above never reached it: the page imports this module.)
vi.mock('@/lib/publicApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchPublicContentList: (...args) => fetchPublicContentList(...args),
}));

vi.mock('@/hooks/useAuthReady', () => ({
  useAuthReady: () => ({ authReady: true }),
}));

// The hook's state is stubbed; which rows may be archived is its real rule.
vi.mock('./livePages/useLivePageArchive', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useLivePageArchive: () => ({
      archivingId: '',
      archiveError: '',
      locallyArchivedKeys: {},
      archiveLivePage: (...args) => archiveLivePage(...args),
      archiveBlockedReason: actual.archiveBlockedReason,
    }),
  };
});

// The real row unless a test sets `rows.standIn`; beforeEach puts it back.
const rows = vi.hoisted(() => ({ standIn: false }));

vi.mock('./livePages/LivePageRow', async (importOriginal) => {
  const { default: LivePageRow } = await importOriginal();
  return {
    /** The real row, or a bare element when a test sets `rows.standIn` (#1194). */
    default: (props) =>
      rows.standIn ? <div data-testid="live-page-row" /> : <LivePageRow {...props} />,
  };
});

const liveItem = (n) => ({
  id: `content-${n}`,
  Title: `Live Page ${n}`,
  slug: `live-page-${n}`,
  Live: true,
  contentStatus: 'published',
  publishedAt: '2026-10-01T00:00:00.000Z',
  'Cloud Provider': 'Azure',
  type: 'framework',
  publishedUrl: `https://hybridcloudworks.com/frameworks/live-page-${n}`,
});

/** The page for a publisher unless `role` says otherwise: Archive is a publisher's edge (AP-F4). */
function renderPage(role = 'publisher') {
  return render(
    <AdminRoleProvider value={role}>
      <MemoryRouter>
        <LivePagesPage />
      </MemoryRouter>
    </AdminRoleProvider>
  );
}

/**
 * A row, by its own name. Rows used to be found by their corner class, which
 * the shared card also carries outside the admin shell: a class lookup then
 * lands on the whole card and sees every row's buttons at once (#2054).
 */
const ROW = '[data-testid="live-page-row"]';

describe('LivePagesPage', () => {
  beforeEach(() => {
    rows.standIn = false;
    getJSON.mockReset();
    fetchPublicContentList.mockReset();
    fetchPublicContentList.mockResolvedValue([]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('shows error state with Try again on fetch failure, recovering on retry', async () => {
    getJSON.mockRejectedValue(new Error('500 Internal Server Error'));
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Live pages could not be loaded');
    expect(alert).toHaveTextContent('500 Internal Server Error');

    getJSON.mockResolvedValue({ items: [liveItem(1)] });
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('Live Page 1')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('displays the truncation banner when 500 or more items are returned', async () => {
    rows.standIn = true;
    const items = Array.from({ length: 500 }, (_, n) => liveItem(n));
    getJSON.mockResolvedValue({ items });
    renderPage();

    const banner = await screen.findByRole('status');
    expect(banner).toHaveTextContent('The first 500 items are shown');
    expect(screen.getByText('500 live pages found')).toBeInTheDocument();
    expect(screen.getAllByTestId('live-page-row')).toHaveLength(500);
  });

  it('does not display the truncation banner one short of the limit, at 499 items', async () => {
    rows.standIn = true;
    getJSON.mockResolvedValue({ items: Array.from({ length: 499 }, (_, n) => liveItem(n)) });
    renderPage();

    expect(await screen.findByText('499 live pages found')).toBeInTheDocument();
    expect(screen.getAllByTestId('live-page-row')).toHaveLength(499);
    expect(screen.queryByText(/The first 500 items are shown/)).not.toBeInTheDocument();
  });

  it("asks for what a visitor can open, ordered by _ts, and lists by the public site's rule (#1992)", async () => {
    getJSON.mockResolvedValue({
      items: [
        // Served by the public site whatever its flag says, and no publish date.
        { ...liveItem(1), Live: false, publishedAt: undefined },
        // Marked live, but a draft: the public site does not serve it.
        { ...liveItem(2), contentStatus: 'drafting' },
        // An unknown published status without the flag: not served either.
        { ...liveItem(3), Live: false, contentStatus: 'published_live' },
      ],
    });
    renderPage();

    expect(await screen.findByText('Live Page 1')).toBeInTheDocument();
    expect(screen.queryByText('Live Page 2')).not.toBeInTheDocument();
    expect(screen.queryByText('Live Page 3')).not.toBeInTheDocument();
    const [[path]] = getJSON.mock.calls;
    expect(path).toBe(PUBLIC_PIECES_QUERY);
    // Not `live=true`: a server from before #1992 ignores `public` and would
    // narrow to the Live flag, leaving out a piece published without it.
    expect(path).not.toContain('live=true');
    // `_ts`, which every document carries, never `publishedAt`, which an
    // ORDER BY leaves out when a page has none.
    expect(path).toContain('sort=_ts');
  });

  it('against a server from before #1992, reads the Live flag and the published statuses (#1992)', async () => {
    getJSON.mockImplementation((path) => {
      if (path === PUBLIC_PIECES_QUERY) {
        return Promise.reject(Object.assign(new Error('sort must be one of'), { status: 400 }));
      }
      if (path.includes('live=true')) return Promise.resolve({ items: [liveItem(1)] });
      // Published without "mark live": the old `live=true` read left it out.
      return Promise.resolve({ items: [liveItem(1), { ...liveItem(2), Live: false }] });
    });
    renderPage();

    expect(await screen.findByText('Live Page 1')).toBeInTheDocument();
    expect(await screen.findByText('Live Page 2')).toBeInTheDocument();
    expect(screen.getAllByTestId('live-page-row')).toHaveLength(2);
    expect(getJSON.mock.calls.map(([path]) => path)).toEqual([
      PUBLIC_PIECES_QUERY,
      ...PUBLIC_PIECES_OLD_SERVER_QUERIES,
    ]);
  });

  it('does not display truncation banner when items are under 500', async () => {
    getJSON.mockResolvedValue({ items: [liveItem(1), liveItem(2)] });
    renderPage();

    expect(await screen.findByText('Live Page 1')).toBeInTheDocument();
    expect(screen.queryByText(/The first 500 items are shown/)).not.toBeInTheDocument();
  });

  it('archives a row from its button with no confirm step, and names the Archive board in its help', async () => {
    archiveLivePage.mockReset();
    getJSON.mockResolvedValue({ items: [liveItem(1), liveItem(2)] });
    renderPage();

    const row = (await screen.findByText('Live Page 2')).closest(ROW);
    fireEvent.click(within(row).getByRole('button', { name: 'Archive' }));

    expect(archiveLivePage).toHaveBeenCalledTimes(1);
    expect(archiveLivePage.mock.calls[0][0]).toMatchObject({
      id: 'content-2',
      __source: 'content',
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /how this works/i }));
    expect(
      screen.getByText(/Archive board; the toast offers Undo for ten seconds/)
    ).toBeInTheDocument();
  });

  // The admin design system keeps explanations off the page (#1951): the
  // sentence that says what the list holds (it was a grey line under the
  // Page's title) and the one that says what the legacy box does are each
  // behind the question mark beside what they explain. One row each, so one
  // that goes missing fails here.
  it.each([
    ['About Published URLs', /Draft, staged, or unpublished items do not appear here/],
    ['About legacy pages', /older records from the retired blogs collection/],
  ])('keeps the explanation behind "%s"', async (name, says) => {
    getJSON.mockResolvedValue({ items: [liveItem(1)] });
    renderPage();
    await screen.findByText('Live Page 1');

    const button = screen.getByRole('button', { name });
    expect(screen.queryByText(says)).toBeNull();
    fireEvent.click(button);
    expect(screen.getByRole('group', { name }).textContent).toMatch(says);
  });

  it('draws the legacy box’s question mark beside its label, not inside it, and pressing it ticks nothing', async () => {
    getJSON.mockResolvedValue({ items: [liveItem(1)] });
    renderPage();
    await screen.findByText('Live Page 1');

    // A button inside a label is read out as part of the box's name by a
    // screen reader. The test environment does not work a name out that
    // way, so this checks where the button is drawn.
    const button = screen.getByRole('button', { name: 'About legacy pages' });
    expect(button.closest('label')).toBeNull();
    fireEvent.click(button);
    expect(
      screen.getByRole('checkbox', { name: 'Include legacy `blogs` pages' })
    ).not.toBeChecked();
    expect(fetchPublicContentList).not.toHaveBeenCalled();
  });

  it('disables Archive on a live page in a status with no archive edge, and its title says why', async () => {
    archiveLivePage.mockReset();
    getJSON.mockResolvedValue({
      items: [liveItem(1), { ...liveItem(2), contentStatus: 'editing' }],
    });
    renderPage();

    const editingRow = (await screen.findByText('Live Page 2')).closest(ROW);
    const blocked = within(editingRow).getByRole('button', { name: 'Archive' });
    expect(blocked).toBeDisabled();
    expect(blocked).toHaveAttribute(
      'title',
      'Only a published or rejected page can be archived; this one is Editing. Open Editor to move it on first.'
    );
    fireEvent.click(blocked);
    expect(archiveLivePage).not.toHaveBeenCalled();

    const publishedRow = screen.getByText('Live Page 1').closest(ROW);
    const offered = within(publishedRow).getByRole('button', { name: 'Archive' });
    expect(offered).toBeEnabled();
    expect(offered).not.toHaveAttribute('title');
  });

  describe('a live page whose record holds no web address (#1976)', () => {
    /** Live and published, with words where the address should be. */
    const oddItem = (n) => ({
      id: `odd-${n}`,
      Title: `Odd Page ${n}`,
      Live: true,
      contentStatus: 'published',
      publishedAt: '2026-10-01T00:00:00.000Z',
      publicUrl: 'see the notes',
    });
    // The row's first sentence (LivePageRow.jsx NO_WEB_ADDRESS), then the whole line.
    const NO_WEB_ADDRESS = 'This record has no web address.';
    const LINE = 'This record has no web address. Use Slug on the Publish page to store one.';

    it('is listed, each as its own row, with the line in place of its address and no Open Live Page', async () => {
      getJSON.mockResolvedValue({ items: [liveItem(1), oddItem(1), oddItem(2)] });
      renderPage();

      expect(await screen.findByText('3 live pages found')).toBeInTheDocument();
      for (const title of ['Odd Page 1', 'Odd Page 2']) {
        const row = screen.getByText(title).closest(ROW);
        expect(within(row).getByText(NO_WEB_ADDRESS, { exact: false })).toHaveTextContent(LINE);
        expect(within(row).queryByRole('link', { name: /open live page/i })).toBeNull();
        // The only links are Open Editor and the Publish page: nothing leads to "#".
        const links = within(row).getAllByRole('link');
        expect(links.map((link) => link.getAttribute('href'))).toEqual([
          '/admin/publish',
          `/admin/editor/${title === 'Odd Page 1' ? 'odd-1' : 'odd-2'}`,
        ]);
      }
      // A row with an address is as it was.
      const usual = screen.getByText('Live Page 1').closest(ROW);
      expect(within(usual).getByRole('link', { name: /open live page/i })).toHaveAttribute(
        'href',
        'https://hybridcloudworks.com/frameworks/live-page-1'
      );
      expect(within(usual).queryByText(NO_WEB_ADDRESS, { exact: false })).toBeNull();
    });

    it('can still be archived from its row: Archive is sent the record, not an address', async () => {
      archiveLivePage.mockReset();
      getJSON.mockResolvedValue({ items: [oddItem(1), oddItem(2)] });
      renderPage();

      const row = (await screen.findByText('Odd Page 2')).closest(ROW);
      const archive = within(row).getByRole('button', { name: 'Archive' });
      expect(archive).toBeEnabled();
      fireEvent.click(archive);
      expect(archiveLivePage).toHaveBeenCalledTimes(1);
      expect(archiveLivePage.mock.calls[0][0]).toMatchObject({ id: 'odd-2', __source: 'content' });
    });

    it('names the Publish page without a link for a role that cannot open it', async () => {
      getJSON.mockResolvedValue({ items: [oddItem(1)] });
      renderPage('editor');

      const row = (await screen.findByText('Odd Page 1')).closest(ROW);
      expect(within(row).getByText(NO_WEB_ADDRESS, { exact: false })).toHaveTextContent(LINE);
      expect(within(row).queryByRole('link', { name: 'Publish' })).toBeNull();
    });

    it('is not a live record with nothing an address could come from: that one is still not listed', async () => {
      getJSON.mockResolvedValue({
        items: [liveItem(1), { id: 'bare-1', Title: 'Bare Page', Live: true }],
      });
      renderPage();

      expect(await screen.findByText('1 live pages found')).toBeInTheDocument();
      expect(screen.queryByText('Bare Page')).toBeNull();
    });
  });

  it('draws two records that share an id, one from each store, as two rows with their own keys', async () => {
    // Two rows with no web address are never merged, so both stores' record
    // with the same id can be on the page at once. Keyed by id alone, React
    // would treat them as one row.
    const shared = {
      id: 'shared-1',
      Live: true,
      contentStatus: 'published',
      publishedAt: '2026-10-01T00:00:00.000Z',
      publicUrl: 'see the notes',
    };
    getJSON.mockResolvedValue({ items: [{ ...shared, Title: 'From Content' }] });
    fetchPublicContentList.mockResolvedValue([{ ...shared, Title: 'From Legacy' }]);
    renderPage();
    expect(await screen.findByText('From Content')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: /legacy/i }));
    expect(await screen.findByText('From Legacy')).toBeInTheDocument();
    expect(screen.getByText('From Content')).toBeInTheDocument();
    const complaints = console.error.mock.calls.map((call) => call.join(' '));
    expect(complaints.filter((text) => /same key/i.test(text))).toEqual([]);
  });

  it('tells an editor Archive needs the publisher role, and a click archives nothing', async () => {
    archiveLivePage.mockReset();
    getJSON.mockResolvedValue({ items: [liveItem(1)] });
    renderPage('editor');

    const row = (await screen.findByText('Live Page 1')).closest(ROW);
    const reason = within(row).getByText('Taking a page off the site needs the publisher role.');
    const gated = within(row).getByRole('button', { name: 'Archive' });
    expect(gated).toHaveAttribute('aria-disabled', 'true');
    expect(gated).toHaveAttribute('aria-describedby', reason.id);
    fireEvent.click(gated);
    expect(archiveLivePage).not.toHaveBeenCalled();
  });
});
