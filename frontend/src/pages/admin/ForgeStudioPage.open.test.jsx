/**
 * Forge Studio opens the document the address names (#2064): on arrival, on
 * the Queue's Open button, and on Back and Forward. It never replaces work
 * that is not saved, asks for each address once, ignores a read that comes
 * back too late, and says on the page when it held an open back.
 *
 * Every read of a document goes through `reads`, so a test can hold one back
 * and answer it later, out of order, or make it fail.
 */
import React, { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ForgeStudioPage from './ForgeStudioPage';

const getJSON = vi.fn();
const postJSON = vi.fn();

vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: vi.fn(),
}));
vi.mock('@/lib/jobs', () => ({ runJob: vi.fn() }));

const CONFIG = {
  ok: true,
  profile: { wordSoup: '', interestAreas: [], certifications: [], speakingTopics: [] },
  suggestions: {},
  prompts: { masterPrompt: '', extraBannedPhrases: [], styleRules: {}, publishThreshold: 80 },
  formats: [{ key: 'how_to', label: 'How-To / Tutorial', wordRange: [1000, 1500] }],
  stats: { totals: {}, formats: {}, today: {}, updatedAt: null },
};

const docOf = (id, title) => ({
  id,
  Title: title,
  Summary: `${title} summary`,
  content: `${title} body`,
  contentStatus: 'drafting',
  activity: [],
  _etag: `e-${id}`,
});

const DOCS = {
  c1: docOf('c1', 'First piece'),
  c2: docOf('c2', 'Second piece'),
  c3: docOf('c3', 'Third piece'),
};

const forged = (id, contentId, title) => ({
  id,
  url: `https://example.com/${id}`,
  title,
  status: 'forged',
  contentId,
  kind: '',
  ideaOrigin: 'imported-source',
  brief: { mode: 'url', sourceUrl: `https://example.com/${id}` },
  addedAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T11:00:00.000Z',
});

const QUEUE = [forged('q-1', 'c1', 'Queue one'), forged('q-2', 'c2', 'Queue two')];

/**
 * The document reads. `hold(id)` makes the next read of that id wait until
 * the test calls the function it returns (with `true` to make it fail).
 */
let held;
let readsOf;
function hold(id) {
  let release;
  held[id] = new Promise((resolve) => {
    release = resolve;
  });
  return async (fail = false) => {
    await act(async () => {
      release(fail);
      await Promise.resolve();
    });
  };
}

async function readDocument(id) {
  readsOf[id] = (readsOf[id] || 0) + 1;
  const waiting = held[id];
  if (waiting) {
    delete held[id];
    if (await waiting) throw new Error('The document was not found.');
  }
  const doc = DOCS[id];
  if (!doc) throw new Error('The document was not found.');
  return { success: true, item: doc };
}

/** The router's navigate and current location, handed to the test. */
const router = { nav: null, location: null };
function RouterProbe() {
  const navigate = useNavigate();
  const current = useLocation();
  useEffect(() => {
    router.nav = navigate;
    router.location = current;
  }, [navigate, current]);
  return null;
}
const nav = (delta) => router.nav(delta);

function renderPage(entry = '/admin/forge-studio') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <RouterProbe />
      <Routes>
        <Route path="/admin/forge-studio" element={<ForgeStudioPage />} />
      </Routes>
    </MemoryRouter>
  );
}

const addressId = () => new URLSearchParams(router.location.search).get('contentId') || '';
const selectedTab = () => screen.getByRole('tab', { selected: true }).textContent;
const heldNotice = () => screen.queryByTestId('forge-open-held');

/** Press Open on the Queue row titled `title` (the Queue tab is opened first). */
async function openFromQueue(title) {
  fireEvent.click(screen.getByRole('tab', { name: 'Queue' }));
  const row = (await screen.findByText(title)).closest('[data-testid="queue-row"]');
  fireEvent.click(within(row).getByRole('button', { name: /^Open/ }));
}

beforeEach(() => {
  held = {};
  readsOf = {};
  getJSON.mockReset();
  postJSON.mockReset();
  getJSON.mockImplementation(async (route) => {
    if (route === 'getForgeConfig') return CONFIG;
    if (route.startsWith('cms/content/item?contentId=')) {
      return readDocument(decodeURIComponent(route.split('=')[1]));
    }
    if (route === 'cms/forge/queue') return { ok: true, items: QUEUE, total: 2, max: 200 };
    if (route.startsWith('cms/content?')) return { items: [] };
    return {};
  });
});

describe('opening the document the address names (#2064)', () => {
  it('Queue → Open loads that document on the Draft tab (it used to land on an empty Draft tab)', async () => {
    renderPage('/admin/forge-studio?tab=queue');
    await openFromQueue('Queue one');
    expect(selectedTab()).toBe('Draft');
    expect(await screen.findByLabelText('Title')).toHaveValue('First piece');
    expect(screen.getByLabelText('Body (markdown)')).toHaveValue('First piece body');
    expect(addressId()).toBe('c1');
    expect(readsOf.c1).toBe(1);
  });

  it('a bookmark opens its document on arrival', async () => {
    renderPage('/admin/forge-studio?tab=draft&contentId=c2');
    expect(await screen.findByLabelText('Title')).toHaveValue('Second piece');
    expect(readsOf.c2).toBe(1);
  });

  it('Back and Forward open the document each address names', async () => {
    renderPage('/admin/forge-studio?tab=draft&contentId=c1');
    expect(await screen.findByLabelText('Title')).toHaveValue('First piece');
    await openFromQueue('Queue two');
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('Second piece'));

    act(() => nav(-1)); // Queue tab, still on c1's address
    act(() => nav(-1)); // the Draft tab on c1
    expect(addressId()).toBe('c1');
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('First piece'));

    act(() => nav(1));
    act(() => nav(1));
    expect(addressId()).toBe('c2');
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('Second piece'));
  });

  it('a new start clears the address, and the old document does not come back over it', async () => {
    renderPage('/admin/forge-studio?tab=draft&contentId=c1');
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('First piece'));
    fireEvent.click(screen.getByRole('tab', { name: 'Start' }));
    fireEvent.click(screen.getByRole('button', { name: /From an idea/ }));
    expect(selectedTab()).toBe('Brief');
    expect(addressId()).toBe('');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByText(/Working on/)).toBeNull();
    expect(readsOf.c1).toBe(1);
  });

  it('an untouched start is not unsaved work: Open replaces it', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /From existing content/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Start' }));
    fireEvent.click(screen.getByRole('button', { name: /From a URL/ }));
    await openFromQueue('Queue one');
    expect(await screen.findByLabelText('Title')).toHaveValue('First piece');
    expect(heldNotice()).toBeNull();
  });
});

describe('unsaved work is never replaced (#2064)', () => {
  it('an edited body of a loaded document stays, and the page says why the other did not open', async () => {
    renderPage('/admin/forge-studio?tab=draft&contentId=c1');
    const body = await screen.findByLabelText('Body (markdown)');
    await waitFor(() => expect(body).toHaveValue('First piece body'));
    fireEvent.change(body, { target: { value: 'My unsaved words' } });

    await openFromQueue('Queue two');
    expect(selectedTab()).toBe('Draft');
    expect(screen.getByLabelText('Body (markdown)')).toHaveValue('My unsaved words');
    expect(heldNotice()).toHaveTextContent(
      'Save or discard your changes to open the other document.'
    );
    // Nothing was even asked for: the guard runs before the read.
    expect(readsOf.c2).toBeUndefined();
  });

  it.each([
    ['Title', 'A better title'],
    ['Summary', 'A changed summary'],
  ])('an edited %s of a loaded document holds the open too', async (label, value) => {
    renderPage('/admin/forge-studio?tab=draft&contentId=c1');
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('First piece'));
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await openFromQueue('Queue two');
    expect(screen.getByLabelText(label)).toHaveValue(value);
    expect(heldNotice()).not.toBeNull();
  });

  it('before any document exists, a typed title holds the open', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /From an idea/ }));
    fireEvent.change(screen.getByLabelText('Working title'), { target: { value: 'My idea' } });
    await openFromQueue('Queue one');
    expect(heldNotice()).not.toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Brief' }));
    expect(screen.getByLabelText('Working title')).toHaveValue('My idea');
    expect(readsOf.c1).toBeUndefined();
  });

  it('before any document exists, a typed brief field holds the open', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /From an idea/ }));
    fireEvent.change(screen.getByLabelText('Objective'), { target: { value: 'Teach it' } });
    await openFromQueue('Queue one');
    expect(heldNotice()).not.toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Brief' }));
    expect(screen.getByLabelText('Objective')).toHaveValue('Teach it');
  });

  it('before any document exists, a changed choice (Publish to) holds the open', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /From an idea/ }));
    fireEvent.change(screen.getByLabelText('Publish to'), { target: { value: 'framework' } });
    await openFromQueue('Queue one');
    expect(heldNotice()).not.toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Brief' }));
    expect(screen.getByLabelText('Publish to')).toHaveValue('framework');
  });

  it('Discard my changes and open it opens the held document, and only then', async () => {
    renderPage('/admin/forge-studio?tab=draft&contentId=c1');
    const body = await screen.findByLabelText('Body (markdown)');
    await waitFor(() => expect(body).toHaveValue('First piece body'));
    fireEvent.change(body, { target: { value: 'My unsaved words' } });
    await openFromQueue('Queue two');
    expect(readsOf.c2).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Discard my changes and open it' }));
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('Second piece'));
    expect(heldNotice()).toBeNull();
    expect(readsOf.c2).toBe(1);
  });

  it('once the edits are saved, the document the address names opens', async () => {
    postJSON.mockResolvedValue({ ok: true, etag: 'e-new', activity: [] });
    renderPage('/admin/forge-studio?tab=draft&contentId=c1');
    const body = await screen.findByLabelText('Body (markdown)');
    await waitFor(() => expect(body).toHaveValue('First piece body'));
    fireEvent.change(body, { target: { value: 'Saved words' } });
    await openFromQueue('Queue two');
    expect(heldNotice()).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('Second piece'));
    expect(postJSON).toHaveBeenCalledWith(
      'cms/forge/save',
      expect.objectContaining({ contentId: 'c1' })
    );
  });
});

describe('reads that come back late, or fail (#2064)', () => {
  it('a bookmark read still out while the owner types does not replace what was typed', async () => {
    const answer = hold('c1');
    renderPage('/admin/forge-studio?tab=brief&contentId=c1');
    const title = await screen.findByLabelText('Working title');
    await waitFor(() => expect(readsOf.c1).toBe(1));
    fireEvent.change(title, { target: { value: 'Typed while it loaded' } });
    await answer();

    expect(screen.getByLabelText('Working title')).toHaveValue('Typed while it loaded');
    await waitFor(() => expect(heldNotice()).not.toBeNull());
    fireEvent.click(screen.getByRole('tab', { name: 'Draft' }));
    expect(screen.queryByLabelText('Body (markdown)')).toBeNull();
    expect(readsOf.c1).toBe(1);
  });

  it('a read that fails shows its error once and is not asked for again until the address changes', async () => {
    const answer = hold('gone');
    renderPage('/admin/forge-studio?tab=draft&contentId=gone');
    await waitFor(() => expect(readsOf.gone).toBe(1));
    await answer(true);
    expect(await screen.findByRole('alert')).toHaveTextContent('The document was not found.');

    // Renders that change nothing about the address ask for nothing.
    fireEvent.click(screen.getByRole('tab', { name: 'Brief' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Draft' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(readsOf.gone).toBe(1);

    // A new address is a new question.
    await openFromQueue('Queue one');
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('First piece'));
  });

  it('a read that comes back after a newer one started changes nothing', async () => {
    renderPage('/admin/forge-studio?tab=queue');
    const late = hold('c1');
    await openFromQueue('Queue one');
    await waitFor(() => expect(readsOf.c1).toBe(1));
    await openFromQueue('Queue two');
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('Second piece'));

    await late();
    expect(screen.getByLabelText('Title')).toHaveValue('Second piece');
    expect(addressId()).toBe('c2');
  });

  it('a read that comes back after the owner moved on neither shows nor writes its id back', async () => {
    renderPage('/admin/forge-studio?tab=queue');
    const late = hold('c1');
    await openFromQueue('Queue one');
    await waitFor(() => expect(readsOf.c1).toBe(1));

    fireEvent.click(screen.getByRole('tab', { name: 'Start' }));
    fireEvent.click(screen.getByRole('button', { name: /From an idea/ }));
    expect(addressId()).toBe('');

    await late();
    expect(addressId()).toBe('');
    expect(selectedTab()).toBe('Brief');
    expect(screen.getByLabelText('Working title')).toHaveValue('');
    expect(screen.queryByText(/Working on/)).toBeNull();
  });
});
