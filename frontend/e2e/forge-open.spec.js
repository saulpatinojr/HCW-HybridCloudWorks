import { test, expect } from './fixtures/entra.js';
import { openTab } from './fixtures/tabs.js';

/**
 * Forge Studio opens the document the address names (#2064).
 *
 * The Queue's Open button, Back, Forward and a bookmark all name a document
 * in the address (`?contentId=`). Before the fix the session read the
 * address once, on arrival, so Open landed on an empty Draft tab. The unit
 * tests (ForgeStudioPage.open.test.jsx) cover each rule; this checks the
 * same journeys in a real browser, where the router, history and timing are
 * the real ones:
 *   - Open, Back and Forward each show the document the address names;
 *   - work that is not saved is never replaced, and the page says so;
 *   - a read still out while the owner types does not land;
 *   - a document that cannot be read is asked for once;
 *   - a read that comes back after the owner moved on changes nothing.
 *
 * Signed in through the credential-free identity in fixtures/entra.js, with
 * the API answered at the network boundary. Every title here is made up.
 */

const doc = (id, title) => ({
  id,
  Title: title,
  Summary: `${title} summary`,
  content: `${title} body`,
  contentStatus: 'drafting',
  activity: [],
  _etag: `e-${id}`,
});

const DOCS = { c1: doc('c1', 'Example first piece'), c2: doc('c2', 'Example second piece') };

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

const QUEUE = {
  ok: true,
  items: [forged('q-1', 'c1', 'Example queue one'), forged('q-2', 'c2', 'Example queue two')],
  total: 2,
  max: 200,
};

/**
 * Answer the Forge Studio routes, and count each document read. `hold(id)`
 * keeps the next read of that id waiting until the function it returns is
 * called. An id not in DOCS answers 404, as a deleted document does.
 */
async function forgeApi(page, identity) {
  // Answered so the "could not be loaded" note does not sit over a phone's buttons.
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-12-05' });
  identity.answerApi('cms/forge/queue', QUEUE);
  identity.answerApi('getForgeConfig', {
    ok: true,
    profile: { wordSoup: '', interestAreas: [], certifications: [], speakingTopics: [] },
    suggestions: {},
    prompts: { masterPrompt: '', extraBannedPhrases: [], styleRules: {}, publishThreshold: 80 },
    formats: [],
    stats: { totals: {}, formats: {}, today: {}, updatedAt: null },
  });
  const reads = {};
  const gates = {};
  await page.route('**/api/cms/content/item?*', async (route) => {
    const id = new URL(route.request().url()).searchParams.get('contentId');
    reads[id] = (reads[id] || 0) + 1;
    const gate = gates[id];
    if (gate) {
      delete gates[id];
      await gate;
    }
    const item = DOCS[id];
    await route.fulfill({
      status: item ? 200 : 404,
      contentType: 'application/json',
      body: JSON.stringify(item ? { success: true, item } : { error: 'Content not found.' }),
    });
  });
  const hold = (id) => {
    let release;
    gates[id] = new Promise((resolve) => {
      release = resolve;
    });
    return () => release();
  };
  return { reads, hold };
}

const contentIdOf = (page) => new URL(page.url()).searchParams.get('contentId') || '';

async function openFromQueue(page, title) {
  await openTab(page, 'Queue');
  const row = page.getByTestId('queue-row').filter({ hasText: title });
  await row.getByRole('button', { name: /^Open/ }).click();
}

const heldNotice = (page) => page.getByTestId('forge-open-held');

/**
 * Sign in on an address that carries a query (a bookmark), the way a person
 * does: open it, press the button, come back to the same address.
 */
async function signInAt(page, address) {
  await page.goto(address);
  await page.getByRole('button', { name: /sign in with microsoft/i }).click();
  await page.waitForURL((url) => url.pathname + url.search === address && !url.hash);
}

test('Open, Back and Forward each show the document the address names', async ({
  page,
  identity,
}) => {
  // Fails if: the session reads `?contentId=` only on arrival (main before
  // #2064): Open lands on an empty Draft tab.
  const { reads } = await forgeApi(page, identity);
  await identity.signIn('/admin/forge-studio');

  await openFromQueue(page, 'Example queue one');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Example first piece');
  await openFromQueue(page, 'Example queue two');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Example second piece');
  expect(contentIdOf(page)).toBe('c2');

  await page.goBack(); // the Queue tab, still on c1's address
  await page.goBack(); // the Draft tab on c1
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Example first piece');
  await page.goForward();
  await page.goForward();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Example second piece');
  expect(reads.c1).toBe(2);
  expect(reads.c2).toBe(2);
});

test('unsaved work is kept, the page says why, and discarding it opens the other document', async ({
  page,
  identity,
}) => {
  // Fails if: the open is not held back when the body was edited.
  const { reads } = await forgeApi(page, identity);
  await identity.signIn('/admin/forge-studio');
  await openFromQueue(page, 'Example queue one');
  const body = page.getByLabel('Body (markdown)');
  await expect(body).toHaveValue('Example first piece body');
  await body.fill('Words the owner has not saved');

  await openFromQueue(page, 'Example queue two');
  await expect(heldNotice(page)).toContainText('Save or discard your changes to open it.');
  await expect(body).toHaveValue('Words the owner has not saved');
  expect(reads.c2).toBeUndefined();

  await page.getByRole('button', { name: 'Discard my changes and open it' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Example second piece');
  await expect(heldNotice(page)).toHaveCount(0);
});

test('before a document exists, a changed choice holds the open until it is changed back', async ({
  page,
  identity,
}) => {
  // Fails if: only a loaded document's text counts as unsaved work.
  const { reads } = await forgeApi(page, identity);
  await identity.signIn('/admin/forge-studio');
  await page.getByRole('button', { name: /From an idea/ }).click();
  await page.getByLabel('Publish to').selectOption('framework');
  await openFromQueue(page, 'Example queue one');
  await expect(heldNotice(page)).toBeVisible();
  await openTab(page, 'Brief');
  await expect(page.getByLabel('Publish to')).toHaveValue('framework');
  expect(reads.c1).toBeUndefined();

  // Back as the start seeded it: nothing is lost, so the document opens.
  await page.getByLabel('Publish to').selectOption('blog');
  await expect(heldNotice(page)).toHaveCount(0);
  await expect.poll(() => reads.c1).toBe(1);
});

test('before a document exists, a typed title holds the open', async ({ page, identity }) => {
  // Fails if: a typed working title is not counted as unsaved work.
  const { reads } = await forgeApi(page, identity);
  await identity.signIn('/admin/forge-studio');
  await page.getByRole('button', { name: /From an idea/ }).click();
  await page.getByLabel('Working title').fill('An idea of my own');
  await openFromQueue(page, 'Example queue two');
  await expect(heldNotice(page)).toBeVisible();
  await openTab(page, 'Brief');
  await expect(page.getByLabel('Working title')).toHaveValue('An idea of my own');
  expect(reads.c2).toBeUndefined();
});

test('a bookmark still loading while the owner types does not replace what was typed', async ({
  page,
  identity,
}) => {
  // Fails if: a read that comes back is applied without checking for work
  // typed while it was out.
  const { reads, hold } = await forgeApi(page, identity);
  const release = hold('c1');
  await signInAt(page, '/admin/forge-studio?tab=brief&contentId=c1');
  await expect.poll(() => reads.c1).toBe(1);
  await page.getByLabel('Working title').fill('Typed while it loaded');
  release();

  await expect(heldNotice(page)).toBeVisible();
  await expect(page.getByLabel('Working title')).toHaveValue('Typed while it loaded');
  await openTab(page, 'Draft');
  await expect(page.getByLabel('Body (markdown)')).toHaveCount(0);
});

test('a document that cannot be read is asked for once', async ({ page, identity }) => {
  // Fails if: a failed read is asked for again on the next render (a loop).
  const { reads } = await forgeApi(page, identity);
  await signInAt(page, '/admin/forge-studio?tab=draft&contentId=gone');
  await expect(page.getByRole('alert').filter({ hasText: 'Content not found.' })).toBeVisible();
  await openTab(page, 'Brief');
  await openTab(page, 'Draft');
  await page.waitForTimeout(1000);
  expect(reads.gone).toBe(1);
});

test('a read that comes back after the owner moved on changes nothing', async ({
  page,
  identity,
}) => {
  // Fails if: a read lands without checking the address is still its own.
  const { reads, hold } = await forgeApi(page, identity);
  await identity.signIn('/admin/forge-studio');
  const release = hold('c1');
  await openFromQueue(page, 'Example queue one');
  await expect.poll(() => reads.c1).toBe(1);
  await openTab(page, 'Start');
  await page.getByRole('button', { name: /From an idea/ }).click();
  expect(contentIdOf(page)).toBe('');
  release();

  await page.waitForTimeout(500);
  expect(contentIdOf(page)).toBe('');
  await expect(page.getByLabel('Working title')).toHaveValue('');
  await expect(page.getByText('Working on')).toHaveCount(0);
});
