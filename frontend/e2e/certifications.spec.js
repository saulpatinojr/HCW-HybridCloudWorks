import { test, expect } from '@playwright/test';

/**
 * The certification window on the public Certifications page, in a real browser, on
 * the desktop and the phone project alike: opened by its address, a
 * prerequisite followed inside the same window and tab, and a public
 * evidence document shown in place and closed again.
 *
 * The list and the document are answered at the network boundary. Every
 * certification, document and address here is made up.
 */

const PICTURE = {
  type: 'document',
  name: 'Example certificate picture.png',
  kind: 'png',
  documentId: 'doc-1',
  attachmentId: '0_a',
};
const PDF = {
  type: 'document',
  name: 'Example score report.pdf',
  kind: 'pdf',
  documentId: 'doc-1',
  attachmentId: '1_b',
};
const LINK = { type: 'link', label: 'Example transcript page', url: 'https://example.com/t' };

const ITEMS = [
  {
    id: 'expert',
    name: 'Example Architect Expert',
    issuer: 'Example Issuer',
    code: 'EX-300',
    issueDate: '2025-01-10',
    display: true,
    certState: true,
    prerequisites: ['associate'],
    evidence: [PICTURE, PDF, LINK],
  },
  {
    id: 'associate',
    name: 'Example Administrator Associate',
    issuer: 'Example Issuer',
    code: 'EX-100',
    issueDate: '2024-01-10',
    display: true,
    certState: true,
  },
];

// A one-pixel PNG and the smallest PDF a viewer accepts.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);
const PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'
);

async function answerTheApi(page) {
  const json = (body, status = 200) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  const stamp = '2026-12-26T00:00:00.000Z';
  // Registered first, so the routes below take a request before it does.
  await page.route('**/api/**', (route) => route.fulfill(json({ error: 'Not found' }, 404)));
  await page.route('**/data/certifications.json', (route) =>
    route.fulfill(json({ generatedAt: stamp, items: ITEMS }))
  );
  await page.route('**/api/public/snapshots/certifications**', (route) =>
    route.fulfill(json({ snapshot: { generatedAt: stamp, items: ITEMS } }))
  );
  await page.route('**/api/public/certifications/expert/evidence/doc-1/0_a', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG })
  );
  await page.route('**/api/public/certifications/expert/evidence/doc-1/1_b', (route) =>
    route.fulfill({ status: 200, contentType: 'application/pdf', body: PDF_BYTES })
  );
}

const heading = (page) => page.getByRole('dialog').getByRole('heading', { level: 2 });

test.describe('the certification window on the Certifications page', () => {
  test.beforeEach(async ({ page }) => {
    await answerTheApi(page);
  });

  test('a prerequisite opens in the same window, tab and site', async ({ page, context }) => {
    await page.goto('/certifications?certification=expert&show=prerequisites');
    const dialog = page.getByRole('dialog');
    await expect(heading(page)).toHaveText('Prerequisites: Example Architect Expert');

    // The window fits the screen, on a phone too.
    const box = await dialog.boundingBox();
    const screen = page.viewportSize();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(screen.width + 1);
    expect(box.y + box.height).toBeLessThanOrEqual(screen.height + 1);

    await dialog.getByRole('link', { name: /Example Administrator Associate/ }).click();
    await expect(heading(page)).toHaveText('Example Administrator Associate');
    await expect(page).toHaveURL(/\/certifications\?certification=associate$/);
    expect(context.pages()).toHaveLength(1);

    // It has neither evidence nor a prerequisite, so its window is its badge
    // alone: no Evidence or Prerequisites icon.
    await expect(dialog.getByRole('navigation')).toHaveCount(0);

    // Back returns to the certification the visitor came from.
    await page.goBack();
    await expect(heading(page)).toHaveText('Prerequisites: Example Architect Expert');
  });

  test('a card opens Evidence; a document is shown in place and closed again', async ({ page }) => {
    await page.goto('/certifications');
    // The list is read once the registry is near the screen, so go there first.
    await page.getByRole('heading', { name: 'Certification Registry' }).scrollIntoViewIfNeeded();
    const group = page.getByRole('button', { name: /Example Issuer/ });
    await group.scrollIntoViewIfNeeded();
    await group.click();
    // A certification with nothing behind it has no Document or Award icon.
    await expect(
      page.getByRole('link', { name: /for Example Administrator Associate/ })
    ).toHaveCount(0);
    await page.getByRole('link', { name: 'Evidence for Example Architect Expert' }).click();

    const dialog = page.getByRole('dialog');
    await expect(heading(page)).toHaveText('Evidence: Example Architect Expert');
    // Opening the window left the page where the visitor was.
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

    const link = dialog.getByRole('link', { name: /Example transcript page/ });
    await expect(link).toHaveAttribute('target', '_blank');

    await dialog.getByRole('button', { name: /Example certificate picture/ }).click();
    const picture = dialog.getByRole('img', { name: PICTURE.name });
    await expect(picture).toBeVisible();
    expect(await picture.getAttribute('src')).toMatch(
      /\/api\/public\/certifications\/expert\/evidence\/doc-1\/0_a$/
    );
    await expect(dialog.getByText(/download/i)).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Back to the list' }).click();
    await dialog.getByRole('button', { name: /Example score report/ }).click();
    const frame = dialog.locator('iframe');
    await expect(frame).toHaveAttribute('src', /^blob:.*#toolbar=0/);
    await expect(frame).toHaveAttribute('title', PDF.name);

    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/certifications$/);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });

  test('Escape closes the window, and an unknown certification says so', async ({ page }) => {
    await page.goto('/certifications?certification=nobody');
    await expect(heading(page)).toHaveText('Certification not found');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
