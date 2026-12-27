import { test, expect } from './fixtures/entra.js';
import { strToU8, zipSync } from 'fflate';
import { DEFAULT_PROGRAMS } from '../../functions/src/lib/ambassador/programs.js';
import { CANONICAL_PROVIDERS } from '../src/lib/providers.js';
import { openTab } from './fixtures/tabs.js';

test('public footer keeps site links without an ambassador credit', async ({ page }) => {
  await page.goto('/about');
  const footer = page.locator('footer');
  await footer.scrollIntoViewIfNeeded();
  await expect(footer.getByRole('link', { name: /ambassador/i })).toHaveCount(0);
  for (const name of ['About', 'Certifications', 'Contact', 'Privacy Policy', 'Terms', 'Admin']) {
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

/**
 * The application window, on made-up data: the program's one application is
 * opened from its card, a file is previewed and chosen from the Doc Vault,
 * and what is typed survives a visit to another tab.
 */
test('a file is previewed and chosen from the vault inside the application window', async ({
  page,
  identity,
}, testInfo) => {
  const application = {
    id: 'application-example',
    programId: EXAMPLE_PROGRAM.id,
    title: 'Example Program',
    status: 'preparing',
    evidenceIds: [],
    responses: [],
    links: [],
    images: [],
    history: [],
    notes: '',
    files: [
      {
        name: 'Example invoice.pdf',
        bytes: 48_000,
        uploadedAt: '2026-11-02T09:00:00.000Z',
        vault: { documentId: 'doc-invoice', attachmentId: '0_att-1' },
        documentType: 'invoice',
      },
    ],
    createdAt: '2026-11-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  };
  const inVault = (documentId, name, category) => ({
    id: '0_att-1',
    documentId,
    name,
    title: name.replace(/\.[^.]+$/, ''),
    kind: name.split('.').pop(),
    category,
    tags: ['Example Program'],
    bytes: 48_000,
    addedAt: '2026-11-02T09:00:00.000Z',
  });
  const saves = [];
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
  identity.answerApi('cms/ambassador/programs', { items: [EXAMPLE_PROGRAM] });
  identity.answerApi('cms/ambassador/applications', () => ({
    items: [{ ...application, ...Object.assign({}, ...saves) }],
  }));
  identity.answerApi('cms/ambassador/evidence', { items: [] });
  identity.answerApi(`cms/ambassador/readiness/${EXAMPLE_PROGRAM.id}`, {
    readiness: { programId: EXAMPLE_PROGRAM.id, score: 0, requirements: [], missing: [] },
  });
  identity.answerApi(`cms/ambassador/applications/${application.id}`, (request) => {
    saves.push(request.postDataJSON());
    return { success: true, item: { ...application, ...request.postDataJSON() } };
  });
  identity.answerApi('cms/doc-vault/files', {
    ok: true,
    truncated: false,
    maxBytes: 20 * 1024 * 1024,
    files: [
      inVault('doc-agreement', 'Example agreement.pdf', 'Agreement'),
      inVault('doc-badge', 'Example badge.png', 'Image'),
      inVault('doc-invoice', 'Example invoice.pdf', 'Invoice'),
    ],
  });
  await identity.signIn('/admin/ambassador');
  // The one answer that is a file and not JSON.
  await page.route('**/api/cms/doc-vault/doc-badge/attachments/**', (route) =>
    route.fulfill({ contentType: 'image/png', path: 'public/icons/providers/azure.png' })
  );

  await openTab(page, 'Programs');
  await page.getByRole('button', { name: 'Open application', exact: true }).click();
  await page.getByRole('tab', { name: /^Dates and notes/ }).click();
  await page.locator('#application-notes').fill('Ask about the renewal date');
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Documents (1)' }).click();
  await expect(page.getByRole('list', { name: 'Invoice or receipt' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('documents.png'), fullPage: true });
  await page.getByRole('button', { name: 'Choose from the vault' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('checkbox', { name: /Example invoice/ })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Preview Example badge.png' }).click();
  // Drawn, not only present: a picture the browser refuses is a broken icon.
  const picture = dialog.getByRole('img', { name: 'Preview of Example badge.png' });
  await expect.poll(() => picture.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await dialog.getByRole('checkbox', { name: /Example agreement/ }).check();
  await expect
    .poll(async () => {
      const bounds = await dialog.boundingBox();
      return bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width;
    })
    .toBe(true);
  await page.screenshot({ path: testInfo.outputPath('picker.png') });
  await dialog.getByRole('button', { name: 'Add 1 file' }).click();
  await expect(page.getByRole('list', { name: 'Agreement' })).toContainText(
    'Example agreement.pdf'
  );
  expect(saves[0].files.map((file) => file.vault.documentId)).toEqual([
    'doc-invoice',
    'doc-agreement',
  ]);

  // Another tab and back: the note is still there, still unsaved.
  await openTab(page, 'Evidence');
  await openTab(page, 'Programs');
  await page.getByRole('button', { name: 'Open application', exact: true }).click();
  await page.getByRole('tab', { name: /^Dates and notes/ }).click();
  await expect(page.locator('#application-notes')).toHaveValue('Ask about the renewal date');
  await page.screenshot({ path: testInfo.outputPath('dates.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
});

/** A small .xlsx, as a spreadsheet program writes one: a cover sheet, then the points. */
function pointsWorkbook() {
  const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const text = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
  const sheet = (rows) => `<worksheet ${main}><sheetData>${rows}</sheetData></worksheet>`;
  const parts = {
    'xl/workbook.xml': `<workbook ${main} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Cover" sheetId="1" r:id="rId1"/><sheet name="Activity" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet ${main}><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': sheet(`<row>${text('A1', 'My points')}</row>`),
    'xl/worksheets/sheet2.xml': sheet(
      `<row>${text('A1', 'Date')}${text('B1', 'Activity')}${text('C1', 'Points')}</row>` +
        `<row><c r="A2" s="1"><v>46085</v></c>${text('B2', 'Example survey')}<c r="C2"><v>3</v></c></row>`
    ),
  };
  return Buffer.from(
    zipSync(Object.fromEntries(Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)])))
  );
}

test('a program held from day one shows its tier, and its spreadsheet is read in the browser', async ({
  page,
  identity,
}, testInfo) => {
  const year = new Date().getFullYear();
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
  identity.answerApi('cms/ambassador/programs', {
    items: [
      {
        ...EXAMPLE_PROGRAM,
        description: 'A made-up program with members from the first day.',
        joining: { model: 'member', since: null },
        membershipStatus: 'active',
        scoring: {
          unit: 'credits',
          tiers: [
            { label: 'First tier', credits: 10 },
            { label: 'Second tier', credits: 20 },
          ],
        },
      },
    ],
  });
  identity.answerApi('cms/ambassador/applications', { items: [] });
  identity.answerApi('cms/ambassador/evidence', {
    items: [
      {
        id: 'evidence-example',
        title: 'Example preview',
        date: `${year}-01-01`,
        sourceModule: 'manual',
        programIds: [EXAMPLE_PROGRAM.id],
        metrics: { credits: 12 },
      },
    ],
  });
  await identity.signIn('/admin/ambassador');
  await openTab(page, 'Programs');
  const card = page.getByTestId('program-card');
  await expect(card.getByTestId('tier-progress')).toContainText('8 points to Second tier');
  await page.screenshot({ path: testInfo.outputPath('member-card.png') });
  await card.getByRole('button', { name: 'Import points' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Choose the points spreadsheet').setInputFiles({
    name: 'points.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: pointsWorkbook(),
  });
  await expect(dialog.getByLabel('What will be imported')).toHaveValue('My points');
  await dialog.getByLabel('Sheet', { exact: true }).selectOption({ label: 'Activity' });
  await expect(dialog.getByLabel('What will be imported')).toHaveValue(
    'Date,Activity,Points\n2026-03-04,Example survey,3'
  );
  await expect(dialog.getByRole('button', { name: 'Import points' })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('points-import.png') });
});
