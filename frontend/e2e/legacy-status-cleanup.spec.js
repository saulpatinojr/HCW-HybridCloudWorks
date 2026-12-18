import { test, expect } from './fixtures/entra.js';

/**
 * The old-label clean-up box on Live Pages keeps its list inside the box
 * (owner report, 2026-12-18, with a screenshot: titles ran out past the right
 * edge, and the labels and both buttons sat outside the box).
 *
 * The shared dialog lays its contents out as a grid, and a grid cell is as
 * wide as its widest content unless told otherwise. Each row held its title
 * on one line, so the longest title set the width of the whole list. The
 * unit tests could not see it: they do not lay anything out. This one
 * measures the box in a browser, at a desktop and a phone width, with titles
 * as long as real ones.
 *
 * Signed in through the credential-free identity in fixtures/entra.js, with
 * the API answered at the network boundary. Every title is made up.
 *
 * Fails if: the list or a row is wider than the box again, a button is drawn
 * outside it, or a long title is cut off rather than wrapped.
 */

const LONG = 'Announcing an Example Feature: Deploy Sample Playbooks at Scale with Made-up Policy';
const PIECES = [
  'A Short Title',
  LONG,
  `${LONG} via Machine Configuration and More Words Still`,
  'Averyveryverylongsinglewordwithoutanyspacesatalltobreakonanywhereinthewholetitleatall',
  ...Array.from({ length: 15 }, (_, i) => `Example Piece Number ${i + 1}: ${LONG}`),
].map((title, i) => ({
  id: `piece-${i}`,
  title,
  slug: `piece-${i}`,
  container: 'content',
  type: 'blog',
  contentStatus: 'published',
  legacyStatus: 'Draft',
}));

/** How far each thing reaches past the box's inner edges, in pixels (0 or less is inside). */
const overhang = (page) =>
  page.evaluate(() => {
    const box = document.querySelector('[role="dialog"]');
    const edge = box.getBoundingClientRect();
    const past = (el) => {
      const r = el.getBoundingClientRect();
      return Math.round(Math.max(r.right - edge.right, edge.left - r.left));
    };
    const list = box.querySelector('ul');
    return {
      list: past(list),
      widestRow: Math.max(...[...list.querySelectorAll('li')].map(past)),
      widestButton: Math.max(...[...box.querySelectorAll('button')].map(past)),
      // A row whose text is wider than the row itself is cut or spills.
      rowsSpilling: [...list.querySelectorAll('li')].filter((li) => li.scrollWidth > li.clientWidth)
        .length,
      boxSpills: box.scrollWidth > box.clientWidth,
      boxPastScreen: Math.round(Math.max(edge.right - window.innerWidth, -edge.left)),
    };
  });

test('the clean-up box keeps its list, its labels and its buttons inside the box', async ({
  page,
  identity,
}) => {
  identity.answerApi('cleanLegacyStatusLabels', {
    success: true,
    dryRun: true,
    field: 'Status',
    cap: 200,
    capReached: false,
    found: PIECES.length,
    alreadyClean: 5,
    items: PIECES,
  });
  await identity.signIn('/admin/live-pages');

  await page.getByRole('button', { name: 'Clean old status labels' }).click();
  const dialog = page.getByRole('dialog', { name: 'Clean old status labels' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Remove the labels' })).toBeVisible();
  // The open animation scales the box; let it settle before measuring.
  await page.waitForTimeout(400);

  expect(await overhang(page)).toEqual({
    list: expect.any(Number),
    widestRow: expect.any(Number),
    widestButton: expect.any(Number),
    rowsSpilling: 0,
    boxSpills: false,
    boxPastScreen: expect.any(Number),
  });
  const measured = await overhang(page);
  expect(measured.list).toBeLessThanOrEqual(0);
  expect(measured.widestRow).toBeLessThanOrEqual(0);
  expect(measured.widestButton).toBeLessThanOrEqual(0);
  expect(measured.boxPastScreen).toBeLessThanOrEqual(0);

  // A long title is wrapped, not cut: the row that holds it is taller than a one-line row.
  const rows = dialog.getByRole('listitem');
  const short = await rows.nth(0).boundingBox();
  const long = await rows.nth(2).boundingBox();
  expect(long.height).toBeGreaterThan(short.height);
});
