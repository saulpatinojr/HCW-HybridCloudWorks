import { test, expect } from './fixtures/entra.js';

/**
 * Retiring certifications in a real browser, on a phone and on a wide screen:
 * the section on a provider's Learn page, and the Calendar's flag a week
 * before. Whether a date, a name or a warning is cut off or lies over another
 * is something only a browser can measure.
 *
 * The clock of the public pages stands at 2026-12-29, the day these dates
 * were read, and the server's answer is written here, so nothing in this file
 * goes out of date when a last day passes.
 */
const READ_ON = '2026-12-29';
const AZ400 = {
  code: 'AZ-400',
  name: 'DevOps Engineer Expert',
  retiresOn: '2027-02-01',
  inEnglish: false,
  otherDay: null,
  url: 'https://learn.microsoft.com/en-us/credentials/certifications/devops-engineer/',
};
const MLA = {
  code: 'MLA-C01',
  name: 'AWS Certified Machine Learning Engineer – Associate',
  retiresOn: '2027-01-13',
  inEnglish: false,
  otherDay: { date: '2026-09-28', inEnglish: true },
  url: 'https://aws.amazon.com/certification/certified-machine-learning-engineer-associate/',
};

const TITLE = 'DevOps Engineer Expert (AZ-400) is retiring';
const WIDE = { width: 1440, height: 900 };

/** Nothing on the page reaches past the screen. */
async function expectToFit(page, what) {
  const { content, screen } = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  expect(content, what).toBeLessThanOrEqual(screen);
}

/** The box is inside the screen's width, and what is in it is not cut off. */
async function expectWhole(page, locator, what) {
  const box = await locator.boundingBox();
  expect(box.x, what).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, what).toBeLessThanOrEqual(page.viewportSize().width + 1);
  const cut = await locator.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(cut, `${what}: cut off`).toBeLessThanOrEqual(1);
  return box;
}

const overlap = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test.describe('a provider’s Learn page', () => {
  for (const [provider, item, words] of [
    ['azure', AZ400, 'Last day to take it: Feb 1, 2027, in 34 days'],
    ['aws', MLA, 'Last day to take it: Jan 13, 2027, in 15 days'],
  ]) {
    test(`${provider}: ${item.code} is listed whole, with its last day beside it`, async ({
      page,
      identity,
      isMobile,
    }) => {
      if (!isMobile) await page.setViewportSize(WIDE);
      await page.clock.setFixedTime(new Date(`${READ_ON}T15:00:00Z`));
      identity.answerApi('public/cert-retirements', {
        success: true,
        items: [item],
        checkedOn: READ_ON,
        unread: 0,
      });
      await page.goto(`/${provider}/education/#retiring`);

      const section = page.getByRole('region', { name: 'Retiring certifications' });
      const row = section.getByRole('listitem').filter({ hasText: item.code });
      // The day count shows that React has taken the pre-rendered page over; a
      // row found before that can be replaced while it is scrolled to.
      await expect(row).toContainText(words);
      await row.scrollIntoViewIfNeeded();
      await expect(row.getByRole('link')).toHaveAttribute('href', item.url);
      await expectToFit(page, 'the page');

      const name = await expectWhole(page, row.getByRole('heading'), 'the name');
      const day = await expectWhole(page, row.getByText('Last day to take it'), 'the last day');
      expect(overlap(name, day), 'the last day lies over the name').toBe(false);
      // Beside the name on a wide screen, under it on a phone.
      if (isMobile) expect(day.y).toBeGreaterThanOrEqual(name.y + name.height);
      else expect(Math.abs(day.y - name.y)).toBeLessThan(name.height);

      const warning = row.getByText('another last day');
      await expect(warning).toHaveCount(item.otherDay ? 1 : 0);
      if (item.otherDay) {
        await expect(warning).toContainText('Sep 28, 2026, in English');
        expect(overlap(await expectWhole(page, warning, 'the warning'), day)).toBe(false);
      }
      // The numbers a reviewer would measure by eye, in the log of the run.
      const { width, height } = await row.boundingBox();
      console.warn(
        `${provider} row: ${Math.round(width)} by ${Math.round(height)}, name at ${Math.round(name.x)},${Math.round(name.y)}, last day at ${Math.round(day.x)},${Math.round(day.y)}`
      );
    });
  }
});

test.describe('the Calendar', () => {
  test('shows the flag, and opens it on the last day and what to do', async ({
    page,
    identity,
    isMobile,
  }) => {
    if (!isMobile) await page.setViewportSize(WIDE);
    identity.answerApi('cms/calendar-alerts', { alerts: [], today: READ_ON });
    identity.answerApi('cms/cert-plans', { exams: [], vouchers: [] });
    identity.answerApi('cms/outlook-calendar', { ok: true, connection: null });
    identity.answerApi('cms/work-bookings', { ok: true, bookings: null });
    identity.answerApi('cms/calendar', (request) => {
      // The grid asks for a window, and the flag is put nine days into it.
      const from = Date.parse(new URL(request.url()).searchParams.get('from'));
      const day = new Date((Number.isFinite(from) ? from : Date.now()) + 9.5 * 86_400_000);
      return {
        items: [
          {
            id: 'cert-retirement:azure:devops-engineer',
            sourceId: 'azure:devops-engineer',
            kind: 'cert-retirement',
            title: TITLE,
            status: 'deadline',
            allDay: true,
            start: day.toISOString().slice(0, 10),
            href: '/azure/education#retiring',
            meta: {
              provider: 'azure',
              examCode: 'AZ-400',
              retiresOn: AZ400.retiresOn,
              vendorUrl: AZ400.url,
            },
          },
        ],
        warnings: [],
      };
    });
    await identity.signIn('/admin/calendar');
    const flag = page.locator('button[data-kind="cert-retirement"]').first();
    await expect(flag).toBeVisible();
    await expectToFit(page, 'the Calendar');
    await flag.click();

    // Opened beside the calendar where there is room, and as a window on a phone.
    const opened = isMobile
      ? page.getByRole('dialog')
      : page.getByRole('region', { name: TITLE, exact: true });
    await expect(opened).toContainText(TITLE);
    await expect(opened).toContainText('Feb 1, 2027');
    // Measured once it has stopped moving in.
    await opened.evaluate((el) => Promise.all(el.getAnimations().map((move) => move.finished)));
    const box = await expectWhole(page, opened, 'the opened flag');
    if (isMobile) {
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height + 1);
    }
    for (const action of ['Add an exam date', 'Read the provider’s page', 'Open the Learn page']) {
      await expectWhole(page, opened.getByRole('link', { name: action }), action);
    }
    await expectToFit(page, 'the Calendar with the flag open');
    console.warn(`calendar flag, opened: ${Math.round(box.width)} by ${Math.round(box.height)}`);
  });
});
