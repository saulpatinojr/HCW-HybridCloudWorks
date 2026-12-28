import { expect, test } from '@playwright/test';

/**
 * The diagram of an architecture design, in a real browser: whether the
 * pressable numbers stand on the numbers in the picture, and whether a step
 * on a phone brings its parts up to a size that can be read. Both are about
 * where things end up on the screen, which no unit test can say.
 */
const PAGE = '/azure/architecture-designs/secure-2-tier-azure/';

const open = async (page) => {
  await page.goto(PAGE);
  const picture = page.getByTestId('diagram-picture');
  await expect(picture).toBeVisible();
  await expect
    .poll(() => picture.locator('img').evaluate((img) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);
  return picture;
};

test.describe('a design’s diagram', () => {
  test('keeps its shape, and lights up exactly over the picture', async ({ page }) => {
    const picture = await open(page);
    await page.getByRole('button', { name: 'Step 1', exact: true }).click();
    const spotlight = page.getByTestId('diagram-spotlight');
    await expect(spotlight).toBeVisible();
    // The phone moves in on the step first, so wait until it stands still.
    await page.waitForTimeout(500);
    const image = await picture.locator('img').boundingBox();
    const light = await spotlight.boundingBox();
    expect(image.width / image.height).toBeCloseTo(1590 / 890, 1);
    for (const side of ['x', 'y', 'width', 'height']) {
      expect(Math.abs(image[side] - light[side]), side).toBeLessThan(1);
    }
    await expect(page.getByTestId('diagram-step')).toContainText('Step 1 of 7');
  });

  test('a mouse can press the number in the picture', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the numbers in the picture are for a mouse');
    const picture = await open(page);
    // A press at a point does not scroll there by itself, as a press on an element does.
    await picture.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const image = await picture.locator('img').boundingBox();
    // Step 3 is drawn at 540, 370 of 1590 by 890.
    await page.mouse.click(
      image.x + (540 / 1590) * image.width,
      image.y + (370 / 890) * image.height
    );
    await expect(page.getByTestId('diagram-step')).toContainText('Step 3 of 7');
  });

  test('on a phone a step fills the frame, and finishing shows it whole', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'only a phone needs it');
    const picture = await open(page);
    const whole = await picture.boundingBox();
    await page.getByRole('button', { name: 'Step 5', exact: true }).click();
    await expect
      .poll(async () => (await picture.boundingBox()).width)
      .toBeGreaterThan(whole.width * 1.8);
    await page.getByRole('button', { name: 'Step 5', exact: true }).click();
    await expect
      .poll(async () => (await picture.boundingBox()).width)
      .toBeLessThan(whole.width * 1.02);
  });
});

test.describe('the doors of a design', () => {
  test('each one opens its part and brings it into view', async ({ page }) => {
    await open(page);
    for (const [door, part, shown] of [
      ['landing-pane-door-key-services', 'services', 'design-service'],
      ['landing-pane-door-security', 'security', 'waf-overall'],
      ['landing-pane-door-outcome', 'build', 'design-terraform'],
      ['landing-pane-door-outcome-2', 'cost', 'monthly-total'],
    ]) {
      await page.getByTestId(door).click();
      await expect(page).toHaveURL(new RegExp(`#${part}$`));
      await expect(page.getByTestId(shown).first()).toBeVisible();
      await expect(page.locator(`#${part}`)).toBeInViewport();
    }
    await page.getByTestId('landing-pane-door-how-it-works').click();
    await expect(page.getByTestId('diagram-step')).toContainText('Step 1 of 7');
    await expect(page.locator('#how-it-works')).toBeInViewport();
  });

  test('a shared link opens the part it names', async ({ page }) => {
    await page.goto(`${PAGE}#cost`);
    await expect(page.getByTestId('monthly-total')).toHaveText('$1,218.74');
    await expect(page.locator('#cost')).toBeInViewport();
  });

  test('nothing is wider than the screen, in any part', async ({ page }) => {
    await open(page);
    for (const part of ['overview', 'services', 'security', 'build', 'cost']) {
      await page.goto(`${PAGE}#${part}`);
      await expect(page.locator(`#${part}`)).toBeAttached();
      const { content, screen } = await page.evaluate(() => ({
        content: document.documentElement.scrollWidth,
        screen: document.documentElement.clientWidth,
      }));
      expect(content, part).toBeLessThanOrEqual(screen);
    }
  });

  test('on a laptop the name, the promise and most of the diagram are on the first screen', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'a phone reads downwards');
    await page.setViewportSize({ width: 1440, height: 900 });
    const picture = await open(page);
    const { y, height } = await picture.boundingBox();
    // Printed so the number is in the log of the run.
    console.warn(`diagram: top ${Math.round(y)}, height ${Math.round(height)}, screen 900`);
    expect(y).toBeLessThan(420);
  });
});

test.describe('every provider’s designs', () => {
  for (const [provider, slug] of [
    ['azure', 'global-data-tier-cosmos-sql'],
    ['aws', 'container-orchestration'],
    ['gcp', 'hybrid-interconnect'],
    ['finops', 'budget-policy-framework'],
  ]) {
    test(`${provider}: the list shows the diagrams, and a design walks through its own`, async ({
      page,
    }) => {
      const fits = () =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
        );
      await page.goto(`/${provider}/architecture-designs/`);
      const pictures = page.locator(`img[src^="/diagrams/${provider}/"]`);
      await expect(pictures).toHaveCount(provider === 'azure' ? 7 : 6);
      for (const picture of await pictures.all()) {
        await picture.scrollIntoViewIfNeeded();
        await expect.poll(() => picture.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      }
      expect(await fits(), 'the list').toBe(true);

      await page.goto(`/${provider}/architecture-designs/${slug}/`);
      await page.getByTestId('landing-pane-door-how-it-works').click();
      await expect(page.getByTestId('diagram-step')).toContainText('Step 1 of');
      expect(await fits(), 'the design').toBe(true);
      await page.goto(`/${provider}/architecture-designs/${slug}/#cost`);
      await expect(page.getByTestId('blueprint-finops-cost-traps')).toBeVisible();
      expect(await fits(), 'its cost traps').toBe(true);
    });
  }
});
