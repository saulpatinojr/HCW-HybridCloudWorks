import { test, expect } from './fixtures/entra.js';
import { DEFAULT_PROGRAMS } from '../../functions/src/lib/ambassador/programs.js';
import { CANONICAL_PROVIDERS } from '../src/lib/providers.js';
import { openTab } from './fixtures/tabs.js';

test('public footer keeps site links without an ambassador credit', async ({ page }) => {
  await page.goto('/about');
  const footer = page.locator('footer');
  await footer.scrollIntoViewIfNeeded();
  await expect(footer.getByRole('link', { name: /ambassador/i })).toHaveCount(0);
  for (const name of ['About', 'Contact', 'Privacy Policy', 'Terms', 'Admin']) {
    await expect(footer.getByRole('link', { name, exact: true })).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
});

// The catalogue's quarterly program: the one seed with an upkeep rule, read
// from the seed rather than named here.
const QUARTERLY = DEFAULT_PROGRAMS.find((program) => program.upkeep?.period === 'quarter');

test('ambassador programme cards and a quarterly program’s details fit desktop and mobile', async ({
  page,
  identity,
}, testInfo) => {
  const programs = DEFAULT_PROGRAMS.map((program, index) => ({
    ...program,
    enabled: true,
    order: index + 1,
    membershipStatus: program.id === QUARTERLY.id ? 'active' : 'none',
  }));
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
  identity.answerApi('cms/ambassador/programs', { items: programs });
  identity.answerApi('cms/ambassador/applications', { items: [] });
  identity.answerApi('cms/ambassador/evidence', { items: [] });
  identity.answerApi(`cms/ambassador/readiness/${QUARTERLY.id}`, {
    readiness: {
      programId: QUARTERLY.id,
      score: 0,
      requirements: [],
      missing: [],
      explanation: 'No evidence filed for this quarter.',
    },
  });
  await identity.signIn('/admin/ambassador');
  await openTab(page, 'Programs');
  const cards = page.getByTestId('program-card');
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeGreaterThan(10);
  const card = cards.filter({ hasText: QUARTERLY.name });
  await expect(card.getByTestId('program-upkeep')).toContainText(
    'contributions filed here, 0 of 2'
  );
  await card.getByRole('button', { name: 'Details', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: QUARTERLY.name, exact: true })).toBeVisible();
  await expect(dialog.getByTestId('program-upkeep-details')).toContainText(
    'Contributions every quarter, at least 2'
  );
  await expect(dialog.getByText('No evidence filed for this quarter.')).toBeVisible();
  await expect
    .poll(async () => {
      const bounds = await dialog.boundingBox();
      return bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width;
    })
    .toBe(true);
  await page.screenshot({ path: testInfo.outputPath('quarterly-details.png'), fullPage: true });
  await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
});

// A made-up program, as the programs route answers one. The built-in
// catalogue is not used here: this test is about one field of the editor.
const EXAMPLE_PROGRAM = {
  id: 'program-example',
  name: 'Example Program',
  provider: 'Example Vendor',
  category: 'community-expert',
  enabled: true,
  order: 1,
  membershipStatus: 'none',
  requirements: [],
  evidenceTypes: [],
  technologies: ['Azure'],
};

// Both themes, because the tick boxes are drawn with the theme's own colours.
for (const theme of ['light', 'dark']) {
  test.describe(`a program's Technologies tick boxes (${theme})`, () => {
    test.use({ colorScheme: theme });

    test('show what is stored, fit the dialog, and a tick is saved as the whole list', async ({
      page,
      context,
      identity,
    }, testInfo) => {
      await context.addInitScript((selected) => {
        try {
          window.localStorage.setItem('hcw-theme', selected);
        } catch {
          /* storage may be unavailable */
        }
      }, theme);
      // What each save of the program sent.
      const saves = [];
      identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
      identity.answerApi('cms/ambassador/programs', { items: [EXAMPLE_PROGRAM] });
      identity.answerApi('cms/ambassador/applications', { items: [] });
      identity.answerApi('cms/ambassador/evidence', { items: [] });
      identity.answerApi(`cms/ambassador/programs/${EXAMPLE_PROGRAM.id}`, (request) => {
        saves.push(request.postDataJSON());
        return { success: true, item: { ...EXAMPLE_PROGRAM, ...request.postDataJSON() } };
      });
      await identity.signIn('/admin/ambassador');
      await openTab(page, 'Settings');
      await page.getByRole('button', { name: 'Edit', exact: true }).click();

      const dialog = page.getByRole('dialog');
      await expect(
        dialog.getByRole('heading', { name: `Edit ${EXAMPLE_PROGRAM.name}`, exact: true })
      ).toBeVisible();
      const boxes = dialog.getByRole('group', { name: 'Technologies' });
      // One box for each entry of the provider list, and the stored one ticked.
      await expect(boxes.getByRole('checkbox')).toHaveCount(CANONICAL_PROVIDERS.length);
      await expect(boxes.getByRole('checkbox', { checked: true })).toHaveCount(1);
      await expect(boxes.getByRole('checkbox', { name: 'Azure', exact: true })).toBeChecked();
      await expect(
        boxes.getByText(
          "A list opened from one of this program's applications starts on the first of these it has."
        )
      ).toBeVisible();

      // The boxes wrap inside the dialog at this width; nothing runs off its side.
      await boxes.scrollIntoViewIfNeeded();
      const inside = await boxes.evaluate((group) => {
        const frame = group.closest('[role="dialog"]').getBoundingClientRect();
        return [group, ...group.querySelectorAll('label')].every((part) => {
          const box = part.getBoundingClientRect();
          return box.left >= frame.left && box.right <= frame.right;
        });
      });
      expect(inside).toBe(true);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      ).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`program-technologies-${theme}.png`) });

      await boxes.getByRole('checkbox', { name: 'Terraform', exact: true }).check();
      await dialog.getByRole('button', { name: 'Save program', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      expect(saves).toHaveLength(1);
      // The whole list, in the provider list's own order.
      expect(saves[0].technologies).toEqual(['Azure', 'Terraform']);
    });
  });
}
