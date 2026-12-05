import { test, expect } from './fixtures/entra.js';

/**
 * Two admin screens on a 360-pixel phone (#2064), measured in a browser:
 *
 * - An open draft with one long unbroken word as its title pushed the Drafts
 *   Page 774 pixels wide.
 * - The model catalogue on AI Engine ran 27 pixels past the screen, its
 *   "Refresh now" and Hide buttons ending at 362.
 *
 * Signed in through the credential-free identity in fixtures/entra.js, with
 * the API answered at the network boundary. Every name is made up.
 */

const PHONE = { width: 360, height: 740 };

/**
 * How far the Page's content reaches past the screen's right edge, in pixels.
 * The admin shell scrolls the Page inside its own box, not the document, so
 * that box is the one measured: the nearest one around the Page's heading
 * that scrolls.
 */
const overflowPastScreen = (page) =>
  page.evaluate(() => {
    let box = document.querySelector('h1');
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    const scroller = box || document.documentElement;
    return Math.max(
      scroller.scrollWidth - scroller.clientWidth,
      document.documentElement.scrollWidth - window.innerWidth
    );
  });

test.describe('admin screens on a 360-pixel phone (#2064)', () => {
  test.skip(({ isMobile }) => isMobile, 'measured at one set phone width');
  test.use({ viewport: PHONE });

  test('an open draft with a long unbroken title stays on the screen', async ({
    page,
    identity,
  }) => {
    const word = 'Unbroken'.repeat(11);
    const draft = {
      id: 'd1',
      title: word,
      subtitle: word,
      contentStatus: 'drafting',
      stage: 'draft',
      live: false,
      origin: 'drafts',
      repoPath: null,
      updatedAt: '2026-12-01T10:00:00.000Z',
      etag: '"e1"',
      actions: { edit: true, save: true, sendToReview: true, backToDrafts: false, delete: true },
      fields: { title: word, subtitle: word, tags: [], body: 'Made-up words.' },
    };
    const { fields: _fields, ...row } = draft;
    identity.answerApi('cms/drafts', { ok: true, drafts: [row] });
    identity.answerApi('cms/drafts/d1', { ok: true, draft });
    await identity.signIn('/admin/drafts');
    await page.getByRole('list', { name: 'Drafts' }).getByRole('button').first().click();
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(word);
    expect(await overflowPastScreen(page)).toBeLessThanOrEqual(0);
  });

  test('the model catalogue stays on the screen', async ({ page, identity }) => {
    const model = 'made-up-model-with-a-long-unbroken-name-preview-2026-12-01';
    identity.answerApi('cms/config/ai-providers', {
      items: [{ id: 'gemini', name: 'Gemini', enabled: true, schemaVersion: 2 }],
    });
    identity.answerApi('cms/ai-model-catalog', {
      catalog: {
        providers: {
          gemini: {
            models: {
              [model]: {
                id: model,
                status: 'live',
                capabilities: ['text', 'vision', 'tools', 'embeddings'],
                pricing: { inputPer1M: 0.25, outputPer1M: 2 },
                firstSeen: '2026-11-01',
                lastSeen: '2026-12-01',
              },
            },
          },
        },
      },
    });
    await identity.signIn('/admin/ai-engine');
    await page.getByRole('button', { name: 'Model catalogue' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Model catalogue' });
    await expect(dialog).toBeVisible();
    // The open animation scales the box; wait for it to settle.
    await page.waitForTimeout(300);
    for (const name of [/Refresh now/, `Hide ${model} for Gemini`]) {
      const box = await dialog.getByRole('button', { name }).boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
    }
    const frame = await dialog.boundingBox();
    expect(frame.x).toBeGreaterThan(0);
    expect(frame.x + frame.width).toBeLessThan(PHONE.width);
  });

  // The review board (#2054, items 17 and 18). A long chip pushed the review
  // page 316 pixels sideways before #2118 cut chips at 16rem; this keeps it so
  // on every board. On the Architecture and Framework boards the Save Draft
  // and Publish buttons ended at 390 and 489, past the screen, in a right-hand
  // column about 170 pixels wide that clipped them rather than scrolled.
  const LONG = 'Made-up-name-with-no-spaces-that-runs-on-and-on-for-the-test';
  const REQUIRES_ACTIONS = new Set(['architecture', 'framework']);
  for (const type of ['blog', 'architecture', 'framework', 'coder_corner']) {
    test(`the ${type} review board with long chips stays on the screen`, async ({
      page,
      identity,
    }) => {
      identity.answerApi('cms/content/item', {
        ok: true,
        item: {
          id: 'item-1',
          type,
          Title: 'A made-up review item',
          contentStatus: 'inspected',
          'Cloud Provider': LONG,
          language: LONG,
          kind: `kind-${LONG}`,
          ideaOrigin: `origin-${LONG}`,
          summary: 'Made-up summary.',
          content: 'Made-up words.',
        },
      });
      await identity.signIn('/admin/review-queue/item-1');
      // One top-level heading, the Page header's: the blog board no longer
      // repeats the title as a second h1 (owner decision, "remove the repeat").
      await expect(
        page.getByRole('heading', { level: 1, name: /made-up review item/i })
      ).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.locator('[data-kind]').first()).toBeVisible();
      expect(await overflowPastScreen(page)).toBeLessThanOrEqual(0);
      for (const name of ['Save Draft', 'Publish']) {
        const button = page.getByRole('button', { name, exact: true });
        // These two boards always draw both buttons, and they are the ones the
        // layout fix keeps on the screen, so a missing button fails the test.
        if (REQUIRES_ACTIONS.has(type)) await expect(button).toHaveCount(1);
        else if ((await button.count()) === 0) continue;
        const box = await button.boundingBox();
        expect(box.x + box.width, name).toBeLessThanOrEqual(PHONE.width);
      }
    });
  }
});
