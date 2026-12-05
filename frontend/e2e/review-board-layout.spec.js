import { test, expect } from './fixtures/entra.js';

/**
 * The Architecture review board on a desktop (#2054, item 17), measured in a
 * browser:
 *
 * - The Overview and Infrastructure text boxes fill their card edge to edge,
 *   and the scrolling tab panel around them sat 1 pixel from the box, so its
 *   edge cut off the 4-pixel keyboard focus ring (2 pixels of gap and 2 of
 *   ring) on the left and the top.
 * - The Infrastructure box was as tall as its whole card under a heading, so
 *   it ran 41 pixels past the card's bottom edge.
 *
 * Signed in through the credential-free identity in fixtures/entra.js, with
 * the API answered at the network boundary. Every name is made up.
 */

/** Room the focus ring needs outside the box: ring-offset-2 plus ring-2. */
const RING = 4;

test.describe('the Architecture review board on a desktop (#2054)', () => {
  test.skip(({ isMobile }) => isMobile, 'measured at one set desktop width');
  test.use({ viewport: { width: 1280, height: 800 } });

  const tabs = [
    { tab: 'Overview', box: 'HTML overview' },
    { tab: 'Infrastructure', box: 'Terraform code' },
  ];
  for (const { tab, box: boxName } of tabs) {
    test(`the ${tab} box keeps its focus ring and stays inside its card`, async ({
      page,
      identity,
    }) => {
      identity.answerApi('cms/content/item', {
        ok: true,
        item: {
          id: 'item-1',
          type: 'architecture',
          Title: 'A made-up blueprint',
          contentStatus: 'inspected',
          overviewHtml: '<p>Made-up overview.</p>',
          terraformCode: '# made-up',
        },
      });
      await identity.signIn('/admin/review-queue/item-1');
      await page.getByRole('tab', { name: tab }).click();
      const box = page.getByRole('textbox', { name: boxName });
      await expect(box).toBeVisible();
      const m = await box.evaluate((el) => {
        let scroller = el.parentElement;
        while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) {
          scroller = scroller.parentElement;
        }
        const s = scroller.getBoundingClientRect();
        const t = el.getBoundingClientRect();
        const card = el.closest('.rounded-xl').getBoundingClientRect();
        return {
          left: t.left - s.left,
          top: t.top - s.top,
          right: s.left + scroller.clientWidth - t.right,
          pastCard: t.bottom - card.bottom,
        };
      });
      expect(m.left, 'room on the left').toBeGreaterThanOrEqual(RING);
      expect(m.top, 'room above').toBeGreaterThanOrEqual(RING);
      expect(m.right, 'room on the right').toBeGreaterThanOrEqual(RING);
      expect(m.pastCard, 'past the card bottom').toBeLessThanOrEqual(0);
    });
  }
});

/**
 * The blog review board's collapsible cards (Summary and the post's content)
 * opened on a mouse click only (#2054). Their heading now holds a real button,
 * so the keyboard reaches it with Tab and opens it with Enter or Space. A
 * browser is used because only a real browser turns those keys into a click.
 */
test.describe('the blog review board from the keyboard (#2054)', () => {
  test.skip(({ isMobile }) => isMobile, 'a keyboard test');
  test.use({ viewport: { width: 1280, height: 800 } });

  test('Tab reaches the Summary card, and Enter and Space open and close it', async ({
    page,
    identity,
  }) => {
    identity.answerApi('cms/content/item', {
      ok: true,
      item: {
        id: 'item-1',
        type: 'blog',
        Title: 'A made-up review item',
        contentStatus: 'inspected',
        summary: 'Made-up summary.',
        content: 'Made-up words.',
      },
    });
    await identity.signIn('/admin/review-queue/item-1');
    const button = page.getByRole('button', { name: 'Summary', exact: true });
    await expect(button).toBeVisible();
    const before = await button.getAttribute('aria-expanded');

    // Tab from the top of the page until the Summary button has focus.
    let reached = false;
    for (let i = 0; i < 80 && !reached; i += 1) {
      await page.keyboard.press('Tab');
      reached = await button.evaluate((el) => el === document.activeElement);
    }
    expect(reached, 'Tab reaches the Summary button').toBe(true);

    const opposite = before === 'true' ? 'false' : 'true';
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', opposite);
    await page.keyboard.press('Space');
    await expect(button).toHaveAttribute('aria-expanded', before);
    // Whichever press opened it, the button names the panel it opened.
    if ((await button.getAttribute('aria-expanded')) !== 'true') await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const panel = await button.getAttribute('aria-controls');
    await expect(page.locator(`[id="${panel}"]`)).toContainText('Made-up summary.');
  });
});
