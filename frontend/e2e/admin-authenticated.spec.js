import { test, expect, STATUS_ANSWERS, STUB_USER } from './fixtures/entra.js';
import { openTab } from './fixtures/tabs.js';

/**
 * The admin portal, signed in (estate review 2026-10-06: QA-1, AP-F1, AP-F2).
 *
 * Every test here signs in the way a person does — open a route, press "Sign
 * in with Microsoft", come back — through the credential-free identity in
 * fixtures/entra.js. The bundle is the production code path built with the
 * placeholder configuration in fixtures/stub-build-env.js; the stub answers the
 * identity host and the API at the network boundary, and nothing in the
 * application knows it is under test.
 *
 * Each test names, in a comment, the change to the product that makes it fail.
 * A test that cannot fail is the defect QA-1 recorded. On 2026-10-07 each named
 * change was made to the source, the bundle rebuilt and the test run against
 * it: eleven made their test fail, and the one that did not is recorded where
 * it applies rather than claimed.
 */

/** The routes the phone shell is checked on (AP-F1 acceptance, QA-1). */
const PHONE_ROUTES = ['/admin', '/admin/review-queue', '/admin/platform-settings', '/admin/health'];

/** Main-frame URLs, in order, so a test can see the journey and not only its end. */
function recordNavigations(page) {
  const urls = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) urls.push(new URL(frame.url()));
  });
  return urls;
}

/**
 * Let the page settle, then return how many admin checks it made. A bound on
 * this is the regression check for the renewal loop fixed in entraAuth.js: an
 * `unknown` answer made the page re-check about 160 times a second.
 */
async function settledStatusCalls(page, identity) {
  await page.waitForTimeout(1500);
  return identity.statusRequests.length;
}

test.describe('signing in', () => {
  test('the callback lands on the route the person asked for, not the portal root', async ({
    page,
    identity,
  }) => {
    // Fails if: MSAL's return-to-start is turned off (`handleRedirectPromise`
    // with `navigateToLoginRequestUrl: false`; the callback page then sends
    // everyone to `/admin`), or the redirect URI stops being the callback
    // route. NOT if AuthCallbackPage's `/admin` fallback loses its pathname
    // check: run against that change on 2026-10-07 it still passed, because
    // MSAL 5 returns to the start page with a full navigation, so the page is
    // gone before the fallback line runs.
    const navigations = recordNavigations(page);
    await identity.signIn('/admin/platform-settings');

    await expect(
      page.locator('#admin-main').getByRole('heading', { level: 1, name: 'Platform Settings' })
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/admin/platform-settings');
    // The authorization response is gone from the address bar and history.
    expect(page.url()).not.toContain('code=');

    // It really went through the callback, carrying the code.
    expect(
      navigations.some((url) => url.pathname === '/auth/callback' && url.hash.includes('code='))
    ).toBe(true);
    const [authorize] = identity.authorizeRequests;
    expect(new URL(authorize.redirect_uri).pathname).toBe('/auth/callback');
    // No account chooser: Microsoft signs in with the session it already has.
    expect(authorize.prompt).toBeUndefined();
    expect(authorize.scope.split(' ')).toContain('api://e2e-hcw-api/access_as_admin');

    // The token the identity host issued is the one the API was shown.
    expect(identity.statusRequests[0].authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    expect(identity.authorizeRequests).toHaveLength(1);
  });

  test('a registry refusal shows the denial and nothing of the admin', async ({
    page,
    identity,
  }) => {
    // Fails if: the guard renders its children for a signed-in non-admin, the
    // denial card changes its copy, or a refusal is treated as an expired
    // session (a second trip to /authorize).
    identity.answerAdminStatus(STATUS_ANSWERS.notAdmin);
    await identity.signIn('/admin/review-queue');

    await expect(page.getByText('Access Denied')).toBeVisible();
    await expect(
      page.getByText(`${STUB_USER.email} is not authorized. Contact the site admin.`)
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Bootstrap My Admin Access' })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'ContentForge' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open menu' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Review Queue' })).toHaveCount(0);
    expect(identity.authorizeRequests).toHaveLength(1);
  });

  test('a token without the admin scope shows the configuration card and does not retry', async ({
    page,
    identity,
  }) => {
    // The API's `WWW-Authenticate: Bearer error="insufficient_scope"`
    // (require-role.js). Fails if: useAdminAuth classifies it as a session
    // problem (it would redirect to /authorize, and come back refused again),
    // the card stops showing the API's description, or the renewal loop
    // returns (the status-call bound).
    identity.answerAdminStatus(STATUS_ANSWERS.insufficientScope);
    await identity.signIn('/admin/review-queue');

    await expect(page.getByText('Admin access is misconfigured')).toBeVisible();
    await expect(
      page.getByText('The access token is missing the access_as_admin scope.')
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in again' })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'ContentForge' })).toHaveCount(0);

    expect(await settledStatusCalls(page, identity)).toBeLessThanOrEqual(4);
    expect(identity.authorizeRequests).toHaveLength(1);
  });

  test('an expired token leads to one re-authentication, once per tab, then an honest card', async ({
    page,
    identity,
  }) => {
    // The API's `WWW-Authenticate: Bearer error="invalid_token"`. Fails if:
    // the automatic re-authentication is removed (one trip to /authorize, not
    // two), the once-per-tab guard is removed (a redirect loop: more trips
    // and no card), or the renewal loop returns (the status-call bound). The
    // reload step also holds the guard to sessionStorage: a module variable
    // would forget across it (reasoned, not run as a mutation).
    identity.answerAdminStatus(STATUS_ANSWERS.invalidToken);
    await page.goto('/admin/review-queue');
    await page.getByRole('button', { name: /sign in with microsoft/i }).click();

    await expect(page.getByText('Could not verify your access')).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByText('Your sign-in needs renewing before we can check your admin access.')
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in again' })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/admin/review-queue');

    // One sign-in, then exactly one re-authentication, and no account
    // chooser on either: the first uses the session Microsoft already has,
    // the second renews the one the site has.
    expect(identity.authorizeRequests).toHaveLength(2);
    expect(identity.authorizeRequests[0].prompt).toBeUndefined();
    expect(identity.authorizeRequests[1].prompt).toBeUndefined();
    expect(identity.authorizeRequests[1].scope.split(' ')).toContain(
      'api://e2e-hcw-api/access_as_admin'
    );
    expect(await settledStatusCalls(page, identity)).toBeLessThanOrEqual(6);

    // Once per TAB: a reload is exactly when a module variable would reset.
    await page.reload();
    await expect(page.getByText('Could not verify your access')).toBeVisible();
    expect(identity.authorizeRequests).toHaveLength(2);
  });
});

test.describe('the drill-down rail on a desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'the rail is the desktop shell; a phone gets the drawer');

  test('drills from every Blade to one Blade’s Pages and back, with every label on screen', async ({
    page,
    identity,
  }) => {
    // Fails if: a label goes back to hover only (nothing to read on touch or
    // by keyboard), choosing a Blade navigates instead of drilling down, or
    // Back stops returning to every Blade.
    await identity.signIn('/admin');
    const rail = page.getByRole('navigation', { name: 'ContentForge' });
    await expect(rail).toHaveAttribute('data-rail-view', 'blades');

    const pipeline = rail.getByRole('button', { name: /^Pipeline/ });
    await expect(pipeline.getByText('Pipeline', { exact: true })).toBeVisible();
    await pipeline.click();

    await expect(rail).toHaveAttribute('data-rail-view', 'pages');
    await expect(page).toHaveURL(/\/admin$/);
    const queue = rail.getByRole('link', { name: /^Review Queue/ });
    await expect(queue.getByText('Review Queue', { exact: true })).toBeVisible();
    await expect(queue).toHaveAccessibleName(/^Review Queue/);
    await expect(rail.getByRole('button', { name: /^Enhanced/ })).toHaveCount(0);

    // Keyboard: choosing a Blade moved focus to Back, and Back returns it to the Blade.
    await expect(rail.getByRole('button', { name: 'Back' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(rail).toHaveAttribute('data-rail-view', 'blades');
    await expect(rail.getByRole('button', { name: /^Pipeline/ })).toBeFocused();
    await expect(rail.getByRole('button', { name: /^Enhanced/ })).toBeVisible();
  });

  test('lists a Page’s tabs in the second sidebar and hides the in-page tab bar beside it', async ({
    page,
    identity,
  }) => {
    // Fails if: the tabs are on screen twice, the sidebar's button stops
    // changing the tab, or Back leaves a desktop with no way to change tab.
    await identity.signIn('/admin/health');
    const tabs = page.getByRole('navigation', { name: 'Tabs' });
    await expect(tabs).toBeVisible();
    await expect(page.getByRole('tablist')).toBeHidden();

    const second = tabs.getByRole('button').nth(1);
    await second.click();
    await expect(page).toHaveURL(/[?&]tab=/);
    await expect(tabs.locator('button[aria-current="page"]')).toHaveText(await second.innerText());

    // Back closes the sidebar, and the in-page tab bar takes over again.
    await page
      .getByRole('navigation', { name: 'ContentForge' })
      .getByRole('button', { name: 'Back' })
      .click();
    await expect(tabs).toHaveCount(0);
    await expect(page.getByRole('tablist')).toBeVisible();
  });

  test('fits the top bar and the four-card strip in a 1440 by 900 window', async ({
    page,
    identity,
  }) => {
    // Fails if: the strip wraps to two rows, a card is taller than its
    // neighbours, or the strip is pushed below the fold.
    await page.setViewportSize({ width: 1440, height: 900 });
    await identity.signIn('/admin');
    const cards = page.getByTestId('kpi-card');
    await expect(cards).toHaveCount(4);
    const boxes = await cards.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { top, bottom, height } = node.getBoundingClientRect();
        return { top: Math.round(top), bottom: Math.round(bottom), height: Math.round(height) };
      })
    );
    expect(new Set(boxes.map((box) => box.top)).size).toBe(1);
    expect(new Set(boxes.map((box) => box.height)).size).toBe(1);
    expect(boxes[0].bottom).toBeLessThan(900);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBe(0);
  });
});

test.describe('the Health page status slot (#1010)', () => {
  test.skip(({ isMobile }) => isMobile, 'measured at both widths from the desktop project');

  /** Five stored results, one per word, so the badges differ in width. */
  const minutesAgo = (n) => new Date(Date.now() - n * 60 * 1000).toISOString();
  const STORED = {
    success: true,
    results: {
      publer: { status: 'healthy', summary: 'Connected.', checkedAt: minutesAgo(3) },
      'batch-inspect': { status: 'degraded', summary: 'Slow.', checkedAt: minutesAgo(4) },
      resend: { status: 'critical', summary: 'Refused.', checkedAt: minutesAgo(5) },
      'lab-agents': {
        status: 'offline',
        summary: 'All 1 agents are offline.',
        checkedAt: minutesAgo(2),
        checkedBy: 'pulse',
      },
    },
    pulse: { lastBeatAt: minutesAgo(2), intervalMs: 300000, lateAfterMs: 900000 },
  };

  /** Each probe card's badge, as its distance from the card's top-right corner. */
  const badgeOffsets = (page) =>
    page.locator('[data-probe]').evaluateAll((cards) =>
      cards.map((card) => {
        const box = card.getBoundingClientRect();
        const badge = card.querySelector('[data-slot="status"] [data-status]');
        const mark = badge.getBoundingClientRect();
        return {
          id: card.dataset.probe,
          status: badge.dataset.status,
          right: Math.round(box.right - mark.right),
          top: Math.round(mark.top - box.top),
        };
      })
    );

  test('every probe card’s badge sits the same distance from its top-right corner, at 1280 and 390', async ({
    page,
    identity,
  }, testInfo) => {
    // Fails if: the header row wraps again (flex-wrap), the text block loses
    // flex-1, or the slot can shrink — a long description then drops the
    // badge under the text, which moves it down and left on every card but
    // the one with the shortest sentence (the bug in #1010).
    identity.answerApi('cms/health/probe-results', STORED);
    await page.setViewportSize({ width: 1280, height: 900 });
    await identity.signIn('/admin/health');
    // At 1280 the tabs are in the shell's Tabs sidebar; the Page's own tab bar
    // is hidden beside it.
    await openTab(page, 'Checks');
    await expect(
      page.locator('[data-probe="batch-inspect"] [data-status="degraded"]')
    ).toBeVisible();
    await expect(page.locator('[data-probe="lab-agents"] [data-status="offline"]')).toBeVisible();

    for (const width of [1280, 390]) {
      // The same page reflowed: one column at 390, three at 1280.
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator('[data-probe="publer"]')).toBeVisible();

      const offsets = await badgeOffsets(page);
      expect(offsets.length).toBeGreaterThanOrEqual(38);
      expect(new Set(offsets.map((o) => o.status))).toEqual(
        new Set(['healthy', 'degraded', 'critical', 'offline', 'unknown'])
      );
      const [first] = offsets;
      for (const offset of offsets) {
        expect({ right: offset.right, top: offset.top }, `${offset.id} at ${width}px`).toEqual({
          right: first.right,
          top: first.top,
        });
      }
      // The admin column scrolls inside the shell, so a full-page capture
      // stops at the viewport: grow the viewport to the column's height for
      // the picture, then measure again at that size.
      const height = await page.evaluate(
        () => document.getElementById('admin-main')?.scrollHeight ?? 900
      );
      await page.setViewportSize({ width, height: Math.min(height + 120, 16000) });
      const tall = await badgeOffsets(page);
      expect(tall.every((o) => o.right === first.right && o.top === first.top)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`health-checks-${width}.png`) });
    }
  });
});

test.describe('the phone shell on a Pixel 5 (AP-F1)', () => {
  test.skip(({ isMobile }) => !isMobile, 'the drawer is the phone shell; mobile-chrome runs it');

  for (const route of PHONE_ROUTES) {
    test(`${route}: a full-width column, a drawer that opens and closes, no sideways scroll`, async ({
      page,
      identity,
    }) => {
      // Fails if: the rail comes back below md (the column drops to about
      // 263 px), the menu button goes, the drawer stops closing on Escape, or
      // anything on the page is wider than the phone.
      await identity.signIn(route);
      const column = page.locator('#admin-main');
      await expect(column.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'ContentForge' })).toBeHidden();
      // The row of tabs is there instead, whole and inside the screen.
      const tabs = await page.getByRole('navigation', { name: 'Main places' }).boundingBox();
      const screen = page.viewportSize();
      expect(tabs.x).toBeGreaterThanOrEqual(0);
      expect(tabs.x + tabs.width).toBeLessThanOrEqual(screen.width);
      expect(tabs.y + tabs.height).toBeLessThanOrEqual(screen.height);

      const width = await column.evaluate((element) => element.getBoundingClientRect().width);
      expect(width).toBeGreaterThanOrEqual(340);

      const menuButton = page.getByRole('button', { name: 'Open menu' });
      await expect(menuButton).toBeVisible();
      await menuButton.click();
      const drawer = page.getByRole('dialog', { name: 'ContentForge' });
      await expect(drawer).toBeVisible();
      const menu = drawer.getByRole('navigation', { name: 'ContentForge menu' });
      await expect(menu.getByRole('link', { name: /^Review Queue/ })).toBeVisible();
      await expect(menu.getByText('Platform Settings', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(menuButton).toBeFocused();

      const overflow = await page.evaluate(() => {
        const main = document.getElementById('admin-main');
        return {
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          column: main.scrollWidth - main.clientWidth,
        };
      });
      expect(overflow).toEqual({ page: 0, column: 0 });
    });
  }
});

/**
 * A dashboard snapshot with a count on every stage that has one, so the
 * badges take their room in the stage boxes the way they do in production.
 */
const DASHBOARD_SNAPSHOT = Object.freeze({
  success: true,
  stats: {
    blog: { needsReview: 4, inProgress: 3, published: 41, total: 48 },
    news: { needsReview: 2, inProgress: 0, published: 6, total: 8 },
    architecture: { needsReview: 1, inProgress: 2, published: 12, total: 15 },
    framework: { needsReview: 0, inProgress: 1, published: 9, total: 10 },
    coder_corner: { needsReview: 1, inProgress: 2, published: 5, total: 8 },
    rejected: 3,
  },
  readyToPublish: 2,
  recentNeedsReview: [],
});

/** Geometry of the pipeline and its card, read in the page. */
async function pipelineLayout(page) {
  await page.getByTestId('pipeline').waitFor();
  return page.evaluate(() => {
    const main = document.getElementById('admin-main');
    const card = document.querySelector('[data-testid="pipeline-card"]').getBoundingClientRect();
    const row = document.querySelector('[data-testid="pipeline"]').getBoundingClientRect();
    const stages = [...document.querySelectorAll('[data-testid="pipeline-stage"]')].map((stage) =>
      stage.getBoundingClientRect()
    );
    const descriptions = [
      ...document.querySelectorAll('[data-testid="pipeline-stage-description"]'),
    ];
    return {
      columnOverflow: main.scrollWidth - main.clientWidth,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      card: { left: card.left, right: card.right },
      row: { left: row.left, right: row.right },
      stageCount: stages.length,
      widths: stages.map((s) => s.width),
      heights: stages.map((s) => s.height),
      columns: new Set(stages.map((s) => Math.round(s.left))).size,
      leftmost: Math.min(...stages.map((s) => s.left)),
      rightmost: Math.max(...stages.map((s) => s.right)),
      cut: descriptions
        .filter((d) => d.scrollWidth > d.clientWidth || d.scrollHeight > d.clientHeight)
        .map(
          (d) =>
            `${d.textContent} (${d.scrollWidth}x${d.scrollHeight} in ${d.clientWidth}x${d.clientHeight})`
        ),
    };
  });
}

/** The assertions every width shares. */
function expectPipelineFits(layout, columns) {
  expect(layout.stageCount).toBe(6);
  expect(layout.columns).toBe(columns);
  expect({ column: layout.columnOverflow, page: layout.pageOverflow }).toEqual({
    column: 0,
    page: 0,
  });
  // Inside the card, and as far from its left edge as from its right.
  expect(layout.row.right).toBeLessThanOrEqual(layout.card.right);
  expect(layout.rightmost).toBeLessThanOrEqual(layout.card.right);
  expect(
    Math.abs(layout.leftmost - layout.card.left - (layout.card.right - layout.rightmost))
  ).toBeLessThanOrEqual(1);
  // Six boxes of one size.
  expect(Math.max(...layout.widths) - Math.min(...layout.widths)).toBeLessThanOrEqual(1);
  expect(Math.max(...layout.heights) - Math.min(...layout.heights)).toBeLessThanOrEqual(1);
  // Every description whole: not cut across, not cut below its two lines.
  expect(layout.cut).toEqual([]);
}

/**
 * The stat tiles: one height across every row, the expected column count,
 * and no label or note cut short.
 */
async function expectStatTilesEven(page, columns) {
  const tiles = await page.getByTestId('stat-tile').evaluateAll((nodes) =>
    nodes.map((tile) => {
      const box = tile.getBoundingClientRect();
      const cut = [...tile.querySelectorAll('span[title]')]
        .filter((line) => line.scrollWidth > line.clientWidth)
        .map((line) => line.textContent);
      return { left: Math.round(box.left), height: box.height, cut };
    })
  );
  expect(tiles).toHaveLength(5);
  expect(new Set(tiles.map((tile) => tile.left)).size).toBe(columns);
  const heights = tiles.map((tile) => tile.height);
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
  expect(tiles.flatMap((tile) => tile.cut)).toEqual([]);
}

test.describe('the dashboard pipeline fits its card on a desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'the phone layout is checked on mobile-chrome below');

  for (const width of [1280, 1440]) {
    test.describe(`${width} px`, () => {
      test.use({ viewport: { width, height: 900 } });

      test('six equal stages in one row inside the card, nothing cut, five even stat tiles', async ({
        page,
        identity,
      }) => {
        // Fails if: the row goes back to `flex` with a `min-w-38` box (the six
        // boxes and chevrons needed ~1072 px of the 926 px card, so Live
        // Pages ran past the card's right edge), a description goes back to
        // one-line `truncate` ("Still being writ…", "Deci…"), the count badge
        // returns to the label's line, or the grid stops giving six columns
        // here. Measured on the old row on 2026-10-08: #admin-main scrolled
        // 97 px sideways at 1280 and 17 px at 1440, and five of the six
        // descriptions were cut. The stat tiles: fails if a tile with a note
        // stretches its row again, or the row stops giving five columns here
        // (`@2xl` would: index.css redefines it as 1400 px).
        identity.answerApi('getAdminDashboardSnapshot', DASHBOARD_SNAPSHOT);
        await identity.signIn('/admin');
        expectPipelineFits(await pipelineLayout(page), 6);
        await expect(page.getByRole('link', { name: /^Publish: .*2 items$/ })).toBeVisible();
        await expectStatTilesEven(page, 5);
      });
    });
  }
});

test.describe('an info card opened by keyboard on a desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'a keyboard journey; the desktop project runs it');

  test('takes focus so its text can be read, returns it on Escape, and closes when Tab moves on', async ({
    page,
    identity,
  }) => {
    // Fails if: focus stays on the button (the next Tab then closes a card
    // nobody reached), Escape strands focus, or the card survives Tab.
    await identity.signIn('/admin/health');
    const button = page
      .locator('#admin-main')
      .getByRole('button', { name: /Health$/ })
      .first();
    await button.focus();
    await page.keyboard.press('Enter');
    const card = page.locator('[data-info-card]');
    await expect(card).toBeVisible();
    await expect(card).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(button).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(card).toBeFocused();
    // Back to the button and forward into the card again: the card is drawn
    // at the end of the page, but Tab treats it as sitting beside its button.
    await page.keyboard.press('Shift+Tab');
    await expect(button).toBeFocused();
    await expect(card).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(card).toBeFocused();
    // Forward off the card: it closes, and focus is on a control of the
    // page, after the button, not stranded at the end of the document.
    await page.keyboard.press('Tab');
    await expect(card).toHaveCount(0);
    await expect(button).not.toBeFocused();
    expect(
      await page.evaluate(() =>
        document.getElementById('admin-main').contains(document.activeElement)
      )
    ).toBe(true);
  });
});

test.describe('an open info card is on top of the page', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'measured at desktop width; the phone test below covers a phone'
  );

  for (const route of ['/admin/live-pages', '/admin/health', '/admin']) {
    test(`${route}: nothing on the page is drawn over the card`, async ({ page, identity }) => {
      // Fails if: the card is drawn inside the page again. It was, beside its
      // button, and the search box and the cards further down the page were
      // layered above it, so their text showed through the card's (seen on
      // the live Live Pages page, 2026-11-29).
      await page.setViewportSize({ width: 1280, height: 900 });
      await identity.signIn(route);
      const button = page
        .locator('#admin-main')
        .getByRole('button', { name: /^(About|How this works)/ })
        .first();
      await button.click();
      const card = page.locator('[data-info-card]');
      await expect(card).toBeVisible();

      // Ask the browser what it paints at a grid of points across the card:
      // every one must be the card or something inside it.
      const covered = await card.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const misses = [];
        for (let row = 1; row < 8; row += 1) {
          for (let column = 1; column < 6; column += 1) {
            const x = box.left + (box.width * column) / 6;
            const y = box.top + (box.height * row) / 8;
            const top = document.elementFromPoint(x, y);
            if (!node.contains(top)) {
              misses.push(`${Math.round(x)},${Math.round(y)}: ${top?.tagName} ${top?.className}`);
            }
          }
        }
        return misses;
      });
      expect(covered).toEqual([]);

      // And it is under its button, inside the window.
      const { box, buttonBox, width, height } = await page.evaluate(() => {
        const rect = (el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        };
        return {
          box: rect(document.querySelector('[data-info-card]')),
          buttonBox: rect(document.querySelector('[aria-expanded="true"]')),
          width: window.innerWidth,
          height: window.innerHeight,
        };
      });
      expect(box.top).toBeGreaterThanOrEqual(buttonBox.bottom);
      expect(box.top - buttonBox.bottom).toBeLessThanOrEqual(16);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      expect(box.bottom).toBeLessThanOrEqual(height);
    });
  }
});

test.describe('an info card whose button is at the foot of the screen', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'measured at desktop width; a phone had room below when it was seen'
  );

  test('opens over its button, so the button and its label stay in view (#1970)', async ({
    page,
    identity,
  }) => {
    // Fails if: the card is pulled up over its own button again, as on the
    // Speaking edit form at 1280 by 720, where it hid the label it explained.
    await page.setViewportSize({ width: 1280, height: 720 });
    await identity.signIn('/admin/health');
    const button = page
      .locator('#admin-main')
      .getByRole('button', { name: /Health$/ })
      .first();
    await expect(button).toBeVisible();
    // Push the page down inside its scrolling column until the button sits
    // 40 px from the window's foot. Only a style is changed; nothing is
    // added to what React draws.
    await button.evaluate((node) => {
      const main = document.getElementById('admin-main');
      main.scrollTop = 0;
      const gap = window.innerHeight - 40 - node.getBoundingClientRect().bottom;
      main.style.paddingTop = `${Math.max(0, gap)}px`;
      main.scrollTop = 0;
    });
    const before = await button.boundingBox();
    expect(720 - (before.y + before.height)).toBeLessThanOrEqual(48);

    await button.click();
    const card = page.locator('[data-info-card]');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-side', 'above');
    await expect(card).toBeFocused();

    const { box, buttonBox, height, onButton } = await page.evaluate(() => {
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      const opener = document.querySelector('[aria-expanded="true"]');
      const at = rect(opener);
      const hit = document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
      return {
        box: rect(document.querySelector('[data-info-card]')),
        buttonBox: at,
        height: window.innerHeight,
        onButton: opener.contains(hit),
      };
    });
    // Its bottom edge is just over the button, and it is on screen.
    expect(box.bottom).toBeLessThanOrEqual(buttonBox.top);
    expect(buttonBox.top - box.bottom).toBeLessThanOrEqual(16);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(height);
    // Nothing of the card is painted over the button.
    expect(onButton).toBe(true);
    // Held inside the room over its button, the screen's 16 px gap kept: the
    // Health card's text is taller than this window, so it is the "neither
    // side has room" case and scrolls inside itself.
    expect(box.top).toBeGreaterThanOrEqual(15);
  });
});

test.describe('a short info card whose button is at the foot of the screen', () => {
  // Both projects run this: the test above is the long card on a desktop,
  // which is held to the room over its button. This is the other half of
  // #1970, a card that fits over its button whole, on a desktop and a phone.
  test('opens whole over its button, in place when it is added, and moves under it when there is room again', async ({
    page,
    identity,
  }) => {
    // Fails if: a card with no room below is pulled up over its own button
    // again, is cut short when it would fit over the button, is placed only
    // after the browser could draw it (its first measure leaves the layout
    // effect), or stays over the button once there is room under it.
    //
    // The calendar alerts are answered so their "could not be loaded" box
    // does not come up: in a window this short it sits on the button, and
    // the press would then scroll the page to reach it.
    identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
    await identity.signIn('/admin');
    const button = page.locator('#admin-main').getByRole('button', { name: 'About The pipeline' });
    await button.scrollIntoViewIfNeeded();
    // Shorten the window until the button sits 40 px from its foot. Nothing
    // on the page is changed, so the card is measured as a visitor has it.
    const { width } = page.viewportSize();
    const found = await button.boundingBox();
    // On a phone the row of tabs covers the foot, so the foot is where it starts.
    const covered = await page.evaluate(() => {
      const tabs = document.querySelector('.admin-tabs').getBoundingClientRect();
      return tabs.height > 0 ? Math.ceil(window.innerHeight - tabs.top) : 0;
    });
    const short = Math.round(found.y + found.height) + 40 + covered;
    await page.setViewportSize({ width, height: short });
    const before = await button.boundingBox();
    expect(short - covered - (before.y + before.height)).toBeLessThanOrEqual(48);
    // Room for a short card over the button, or this is not the case it tests.
    expect(before.y).toBeGreaterThanOrEqual(200);

    // Note where the card is at the moment it is added to the page.
    await page.evaluate(() => {
      window.__cardWhenAdded = null;
      new MutationObserver((_, observer) => {
        const card = document.querySelector('[data-info-card]');
        if (!card) return;
        const { top, bottom } = card.getBoundingClientRect();
        window.__cardWhenAdded = { top, bottom };
        observer.disconnect();
      }).observe(document.body, { childList: true });
    });
    await button.click();
    const card = page.locator('[data-info-card]');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-side', 'above');
    await expect(card).toBeFocused();

    const seen = await page.evaluate(() => {
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      const opener = document.querySelector('[aria-expanded="true"]');
      const node = document.querySelector('[data-info-card]');
      const at = rect(opener);
      const hit = document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
      return {
        box: rect(node),
        buttonBox: at,
        width: window.innerWidth,
        whenAdded: window.__cardWhenAdded,
        cut: node.scrollHeight - node.clientHeight,
        onButton: opener.contains(hit),
      };
    });
    // Its bottom edge is just over the button, and nothing of it is on the button.
    expect(seen.box.bottom).toBeLessThanOrEqual(seen.buttonBox.top);
    expect(seen.buttonBox.top - seen.box.bottom).toBeLessThanOrEqual(16);
    expect(seen.onButton).toBe(true);
    // All of it is on screen and none of its text is cut: it does not scroll inside itself.
    expect(seen.box.top).toBeGreaterThanOrEqual(15);
    expect(seen.box.left).toBeGreaterThanOrEqual(0);
    expect(seen.box.right).toBeLessThanOrEqual(seen.width);
    expect(seen.cut).toBeLessThanOrEqual(0);
    // It was already there when it was added, not moved there afterwards.
    expect(seen.whenAdded).toEqual({ top: seen.box.top, bottom: seen.box.bottom });

    // The window grows again: there is room under the button, so the card moves there.
    await page.setViewportSize({ width, height: short + 400 });
    await expect(card).toHaveAttribute('data-side', 'below');
    const after = await page.evaluate(() => ({
      top: document.querySelector('[data-info-card]').getBoundingClientRect().top,
      buttonBottom: document.querySelector('[aria-expanded="true"]').getBoundingClientRect().bottom,
    }));
    expect(after.top).toBeGreaterThanOrEqual(after.buttonBottom);
    expect(after.top - after.buttonBottom).toBeLessThanOrEqual(16);

    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
  });
});

test.describe('a dialog opened while an info card is open', () => {
  test.skip(({ isMobile }) => isMobile, 'a keyboard shortcut; the desktop project runs it');

  test('the command palette on Ctrl+K is drawn over the card, never under it', async ({
    page,
    identity,
  }) => {
    // Fails if: the card goes back to a layer above the one dialogs use. It
    // then stayed on top of the palette and took the presses meant for it.
    await page.setViewportSize({ width: 1280, height: 900 });
    await identity.signIn('/admin/health');
    await page
      .locator('#admin-main')
      .getByRole('button', { name: /Health$/ })
      .first()
      .click();
    await expect(page.locator('[data-info-card]')).toBeVisible();

    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog');
    await expect(palette).toBeVisible();
    // Wait until the palette has stopped moving. It slides down into place
    // for a fifth of a second, and a point measured mid-slide can sit above
    // the top of the screen, where nothing is drawn: on a slow runner that
    // read as five "misses" on the top row (#2118, CI). Same wait as
    // picker-forms.spec.js.
    await palette.evaluate((node) =>
      Promise.all(node.getAnimations().map((moving) => moving.finished))
    );

    // Ask the browser what it paints across the palette: every point is the
    // palette's, whether or not the card is still open underneath.
    const misses = await palette.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const out = [];
      for (let row = 1; row < 6; row += 1) {
        for (let column = 1; column < 6; column += 1) {
          const x = box.left + (box.width * column) / 6;
          const y = box.top + (box.height * row) / 6;
          const top = document.elementFromPoint(x, y);
          if (!node.contains(top)) out.push(`${Math.round(x)},${Math.round(y)}: ${top?.tagName}`);
        }
      }
      return out;
    });
    expect(misses).toEqual([]);
    // And typing goes to the palette.
    await page.keyboard.type('health');
    await expect(
      palette.getByRole('combobox').or(palette.getByRole('textbox')).first()
    ).toHaveValue('health');
  });
});

test.describe('an open info card on a Pixel 5', () => {
  test.skip(({ isMobile }) => !isMobile, 'the phone placement; mobile-chrome runs it');

  for (const [route, name] of [
    ['/admin/health', /Health$/],
    ['/admin', 'About The pipeline'],
  ]) {
    test(`${route}: the card stays inside the screen, under its button, and the page does not scroll sideways`, async ({
      page,
      identity,
    }) => {
      // Fails if: the card is positioned from its button again (a 320 px card
      // starting mid-screen runs off the right edge), or it covers its button.
      await identity.signIn(route);
      const button = page.locator('#admin-main').getByRole('button', { name }).first();
      await button.scrollIntoViewIfNeeded();
      // Note where the card is at the moment it is added to the page, before
      // the browser has drawn it. Fails if: the card's place is applied only
      // after it is added, so the browser can draw it for a moment at the
      // top of the screen. This asks for a little more than "before the
      // draw": the place must be applied in the same pass that adds the
      // card, which is what a layout effect does in the React installed
      // today. If a later React applies it one step later and the screen is
      // still right, it is this check that needs changing, not the card.
      await page.evaluate(() => {
        window.__cardTopWhenAdded = null;
        new MutationObserver((_, observer) => {
          const card = document.querySelector('[data-info-card]');
          if (!card) return;
          window.__cardTopWhenAdded = card.getBoundingClientRect().top;
          observer.disconnect();
        }).observe(document.body, { childList: true });
      });
      await button.click();
      const card = page.locator('[data-info-card]');
      await expect(card).toBeVisible();

      const { box, buttonBox, width, overflow, topWhenAdded } = await page.evaluate(() => {
        const main = document.getElementById('admin-main');
        const rect = (el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        };
        return {
          box: rect(document.querySelector('[data-info-card]')),
          buttonBox: rect(document.querySelector('[aria-expanded="true"]')),
          width: window.innerWidth,
          topWhenAdded: window.__cardTopWhenAdded,
          overflow: {
            page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            column: main.scrollWidth - main.clientWidth,
          },
        };
      });
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      expect(box.top).toBeGreaterThanOrEqual(buttonBox.bottom);
      // Directly under it, not somewhere further down: pinned from the
      // screen, with only the card's own small gap between them.
      expect(box.top - buttonBox.bottom).toBeLessThanOrEqual(16);
      expect(overflow).toEqual({ page: 0, column: 0 });
      // It was already there when it was added, not moved there afterwards.
      expect(topWhenAdded).toBe(box.top);

      // The whole card is on screen (it scrolls inside itself when its text
      // is long): a fixed card does not scroll with the page, so anything
      // below the screen's foot could not be read.
      const height = await page.evaluate(() => window.innerHeight);
      expect(box.bottom).toBeLessThanOrEqual(height);

      // A tap on the card's own text leaves it open; a tap elsewhere closes it.
      await card.click({ position: { x: 20, y: 20 } });
      await expect(card).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(card).toHaveCount(0);
    });
  }
});

test.describe('the dashboard pipeline fits its card on a Pixel 5', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile-chrome runs the phone layout');

  test('two equal columns inside the card, nothing cut, stat tiles two to a row', async ({
    page,
    identity,
  }) => {
    // Fails if: the grid drops to one column or overflows the phone, or a
    // description is cut. Same measurements as the desktop widths, and the
    // stat tiles two to a row, even, with nothing cut.
    identity.answerApi('getAdminDashboardSnapshot', DASHBOARD_SNAPSHOT);
    await identity.signIn('/admin');
    expectPipelineFits(await pipelineLayout(page), 2);
    await expectStatTilesEven(page, 2);
  });
});
