/**
 * The admin Pages the contrast scan opens (`npm run a11y:contrast`,
 * scripts/axe-theme-scan.mjs), and what the pretend API answers on each.
 *
 * ONE PAGE FROM EVERY BLADE (owner decision 2026-12-01, #1953). A Blade is a
 * group in the admin sidebar. scripts/axe-theme-scan.test.js reads the nav
 * registry (src/config/adminNav.js) and fails when a Blade has no Page in
 * this list, so a new Blade cannot be added without a scanned Page.
 *
 * WHY SOME PAGES CARRY ANSWERS. The test sign-in (fixtures/entra.js) answers
 * every API call with an empty body, so a Page that lists stored records
 * draws only its "nothing here yet" line. A scan of that line says little
 * about the Page. So a Page that needs records gets a few made-up ones here,
 * chosen to draw each state the Page can show (a failed item, an expired
 * one, a switched-off one). The records are invented: no real person,
 * program, certificate, directory or address appears in this file. The one
 * exception is the five AI providers on the AI Engine, which carry their
 * real ids and names, because the vendor badge beside each is drawn from
 * the id and would not appear for a made-up one. This file is test code;
 * no public page reads it.
 *
 * `ready` IS A LIST, ONE ENTRY FOR EACH REQUEST THE PAGE MAKES. Each entry
 * is something the Page draws only when that request was answered: a table
 * row, a card, a switch. The scan waits for every one of them. When one
 * never appears (the Page is still loading, or shows an error where that
 * part should be) the Page is reported under "Route errors" and not counted
 * as clean. One entry is not enough for a Page that makes several requests:
 * with a single entry, the AI Engine was counted clean while its switches
 * had failed to load (found in review of #1953). An entry is a CSS selector
 * looked for inside the Page (`#admin-main`), with Playwright's `:has-text()`
 * where only the words tell one answer from another.
 *
 * `notices` is how many messages the Page is expected to show when it is
 * checked: an error box (`role="alert"`) or a status line (`role="status"`).
 * Leave it out for none, which is every Page today. A Page that shows a
 * different number is reported under "Route errors", so an error box that
 * was not planned cannot be scanned as if it were the Page.
 *
 * An answer may be a function: fixtures/entra.js calls it with the request,
 * which lets a date be worked out from today so the same states are drawn
 * whenever the scan runs.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` for the day `days` from now (UTC), negative for the past. */
const dayFromNow = (days) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

/** An ISO time `hours` ago. */
const hoursAgo = (hours) => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

// ── Every admin Page ─────────────────────────────────────────────────────────

/**
 * The shell (the frame around every admin Page) asks for the owner's
 * calendar alerts on sign-in. An empty body is not the shape it expects, so
 * it put a notice in the bottom left corner of every Page: "Calendar alerts
 * could not be loaded just now", with two buttons, drawn over the last two
 * buttons of the rail. The owner does not normally see that notice. This is
 * the answer for "no alerts", so each Page is scanned as the owner sees it.
 * Nothing under the notice was being skipped (each Page simply had three
 * more pieces of text checked: the sentence and the two buttons). The price
 * is that the notice itself is no longer checked on any Page.
 */
const noAlerts = () => ({ today: dayFromNow(0), alerts: [] });

const SHELL_API = Object.freeze({ 'cms/calendar-alerts': noAlerts });

// ── Enhanced: Labs ───────────────────────────────────────────────────────────

/** One kind of check the lab agent can run, as the snapshot lists it. */
const jobType = (type) => ({
  type,
  description: `Example check: ${type}.`,
  payloadEncodings: ['text'],
});

/** The same checks the Page offers when the snapshot names none (labsView.js). */
const JOB_TYPES = [
  'shell-echo',
  'terraform-validate',
  'ansible-check',
  'helm-template',
  'kubeconform',
];

/**
 * The Labs snapshot: one agent that reported a moment ago, so the Page's
 * header reads "Healthy". The catalogue table itself is a file in the
 * repository and has rows whatever the API answers; the header's word is
 * the one thing on this Tab that only this answer draws. With no agent (or
 * a failed read) it reads "Offline".
 */
const labsSnapshot = () => ({
  agents: [
    {
      agentId: 'example-agent',
      hostname: 'example-host',
      status: 'idle',
      active: true,
      capabilities: ['terraform-validate'],
      lastSeenAt: new Date().toISOString(),
    },
  ],
  jobs: [],
  jobTypes: JOB_TYPES.map(jobType),
});

const LABS_PAGE = {
  route: '/admin/labs',
  ready: [
    'tr[data-lab]', // the catalogue file
    '[data-status="healthy"]', // getLabsSnapshot
  ],
  api: { getLabsSnapshot: labsSnapshot },
};

// ── Creative: AI Engine ──────────────────────────────────────────────────────

/** One provider card. `id` is one the vendor badge knows, so its mark is drawn. */
const provider = (id, name, order, extra = {}) => ({
  id,
  name,
  order,
  description: `Example models from ${name}.`,
  notes: 'Example setup note.',
  enabled: true,
  status: 'untested',
  schemaVersion: 2,
  ...extra,
});

const PROVIDERS = [
  provider('gemini', 'Gemini', 1, { status: 'connected', latencyMs: 420, lastTested: hoursAgo(2) }),
  provider('openai', 'OpenAI', 2, {
    status: 'error',
    lastTested: hoursAgo(3),
    lastTestError: 'Example failure: the key was refused.',
  }),
  provider('anthropic', 'Claude', 3),
  provider('nvidia', 'NVIDIA API', 4, { enabled: false }),
  provider('foundry', 'Microsoft Foundry', 5, { enabled: false, status: 'unavailable' }),
];

/** One model in a provider's list. */
const model = (id, extra = {}) => [id, { id, status: 'live', capabilities: ['text'], ...extra }];

const modelCatalog = () => ({
  catalog: {
    providers: {
      gemini: {
        stale: false,
        refresh: { lastOk: hoursAgo(20) },
        models: Object.fromEntries([model('example-fast-1'), model('example-large-1')]),
      },
      openai: {
        stale: true,
        refresh: { lastOk: hoursAgo(24 * 20), lastError: 'Example failure: the list timed out.' },
        models: Object.fromEntries([
          model('example-mini-1', { unpriced: true }),
          model('example-old-1', { status: 'retired' }),
        ]),
      },
    },
  },
});

const ROUTING = {
  selection: {
    version: 2,
    global: {
      priority: [
        { provider: 'gemini', model: null },
        { provider: 'openai', model: 'example-mini-1' },
        { provider: 'anthropic', model: null },
      ],
    },
    tasks: {},
    updatedAt: 'r1',
  },
  providers: PROVIDERS.map((row) => row.id),
};

const EFFECTIVE_ROUTING = {
  tasks: {},
  priority: [
    { provider: 'gemini', model: null, defaults: { general: 'example-fast-1' } },
    { provider: 'openai', model: 'example-mini-1' },
    { provider: 'anthropic', model: null, defaults: {} },
  ],
  availability: {
    keyed: ['gemini', 'openai', 'anthropic'],
    enabled: ['gemini', 'openai', 'anthropic'],
    disabled: ['nvidia', 'foundry'],
  },
};

/** One row under "AI features" (called "Where AI is used" until #1951). */
const feature = (label) => ({
  label,
  description: `Example: what ${label.toLowerCase()} asks a model for.`,
  route: 'Example route',
});

const AI_FEATURES = {
  features: { drafting: true, captions: false },
  catalogue: { drafting: feature('Drafting'), captions: feature('Captions') },
};

const AI_ENGINE_PAGE = {
  route: '/admin/ai-engine',
  ready: [
    '[data-brand="gemini"]', // cms/config/ai-providers: a provider card's vendor badge
    'span:has-text("1 MCP server active")', // cms/config/mcp-servers: the header's count
    '[role="switch"][aria-label="Drafting"]', // cms/ai-features
    '[data-provider="openai"]', // cms/ai-routing: a row of the Priority list
    '[data-testid="priority-will-use-gemini"]:has-text("example-fast-1")', // cms/ai-routing/effective
    'button[aria-label="Models for Gemini"]', // cms/ai-model-catalog: a card's model list
  ],
  api: {
    'cms/config/ai-providers': { items: PROVIDERS },
    'cms/config/mcp-servers': {
      items: [{ id: 'example-tools', name: 'Example tools', enabled: true, status: 'connected' }],
    },
    'cms/ai-features': AI_FEATURES,
    'cms/ai-routing': ROUTING,
    'cms/ai-routing/effective': EFFECTIVE_ROUTING,
    'cms/ai-model-catalog': modelCatalog,
  },
};

// ── Amplify: Calendar ────────────────────────────────────────────────────────

/**
 * One calendar item. `day` counts from the first day the grid shows, and
 * `hour` is the local hour; without an hour the item lasts all day.
 */
const calendarItem = (gridStart, [kind, status, title, day, hour]) => {
  const allDay = hour === undefined;
  const at = new Date(gridStart + day * DAY_MS + (hour ?? 12) * 60 * 60 * 1000).toISOString();
  return {
    id: `${kind}-${day}-${status}`,
    sourceId: `${kind}-${day}`,
    kind,
    status,
    title,
    allDay,
    start: allDay ? at.slice(0, 10) : at,
    meta: {},
  };
};

/**
 * `[kind, status, title, day, hour]`: every kind the calendar draws, an item
 * that is over, one that failed, and two that share a quarter of an hour.
 */
const CALENDAR_ROWS = [
  ['content', 'published', 'Example article, already live', 1, 9],
  ['newsletter', 'sent', 'Example issue 1', 4, 8],
  ['content', 'scheduled', 'Example article', 9, 9],
  ['social', 'scheduled', 'Example post', 9, 9],
  ['content', 'failed', 'Example article that did not publish', 11, 10],
  ['speaking', 'deadline', 'Example talk: proposals close', 12],
  ['newsletter', 'scheduled', 'Example issue 2', 16, 8],
  ['speaking', 'accepted', 'Example talk', 18, 14],
  ['audio', 'scheduled', 'Example audio chapter', 19, 7],
  ['certification', 'deadline', 'Example Certification expires', 23],
  ['ambassador', 'deadline', 'Example Program: applications close', 24],
  ['alert', 'open', 'Example alert', 26],
  ['renewal', 'scheduled', 'Example Service renews', 27],
];

/** The grid asks for a window (`from`); the items are placed inside it. */
const calendar = (request) => {
  const from = Date.parse(new URL(request.url()).searchParams.get('from'));
  const gridStart = Number.isFinite(from) ? from : Date.now();
  return { items: CALENDAR_ROWS.map((row) => calendarItem(gridStart, row)), warnings: [] };
};

/** Approved content with no publish time, for the Unscheduled panel. */
const unscheduledContent = {
  items: [
    { id: 'c1', Title: 'Example approved piece', contentStatus: 'approved', type: 'blog' },
    { id: 'c2', Title: 'Example ready piece', contentStatus: 'forge_ready', type: 'framework' },
  ],
};

/** One of the owner's own alerts, as the alerts panel lists it. */
const alert = (id, title, state, daysUntilDue, extra = {}) => ({
  id,
  title,
  state,
  status: state,
  daysUntilDue,
  dueDate: dayFromNow(daysUntilDue),
  dueTime: null,
  link: '',
  note: 'Example note.',
  snoozedUntil: null,
  ...extra,
});

/**
 * Three alerts, of which the panel under the grid draws one card: it opens
 * on its "Open" filter, and the snoozed and finished ones are behind filter
 * buttons the scan does not press (the buttons show their counts). None is
 * due within a week, so the sign-in pop-up, which would cover the Page,
 * stays closed.
 */
const calendarAlerts = () => ({
  today: dayFromNow(0),
  alerts: [
    alert('a1', 'Example alert', 'open', 20),
    alert('a2', 'Example snoozed alert', 'snoozed', 25, { snoozedUntil: dayFromNow(10) }),
    alert('a3', 'Example finished alert', 'done', -5),
  ],
});

const CALENDAR_PAGE = {
  route: '/admin/calendar',
  ready: [
    'button[data-kind="content"][data-status="failed"]', // cms/calendar: an item on the grid
    'div[draggable="true"]:has-text("Example approved piece")', // cms/content: an Unscheduled card
    'li[data-state="open"]:has-text("Example alert")', // cms/calendar-alerts: the alert's card
  ],
  api: {
    'cms/calendar': calendar,
    'cms/content': unscheduledContent,
    'cms/calendar-alerts': calendarAlerts,
  },
};

// ── Spotlight: Certifications ────────────────────────────────────────────────

/** One certification. `expiresIn` is days from today; none means it never expires. */
const certification = (order, name, expiresIn, extra = {}) => ({
  id: `cert-example-${order}`,
  name,
  code: `EX-${order}00`,
  issuer: 'Example Issuer',
  issueDate: dayFromNow(-400),
  expDate: expiresIn === null ? null : dayFromNow(expiresIn),
  display: true,
  featured: false,
  display_order: order,
  verifyUrl: `https://example.com/verify/${order}`,
  ...extra,
});

/** A featured one, one expiring soon, one expired, one hidden, one plain. */
const certifications = () => ({
  items: [
    certification(1, 'Example Certification: Architect', 500, { featured: true }),
    certification(2, 'Example Certification: Administrator', 30),
    certification(3, 'Example Certification: Developer', -30),
    certification(4, 'Example Certification: Associate', null, {
      display: false,
      issuer: 'Second Example Issuer',
      verifyUrl: '',
    }),
    certification(5, 'Example Certification: Fundamentals', null),
  ],
});

const CERTIFICATIONS_PAGE = {
  route: '/admin/certifications',
  ready: ['[data-testid="cert-card"]'], // cms/certifications, the one request this Tab makes
  api: { 'cms/certifications': certifications },
};

// ── The list ─────────────────────────────────────────────────────────────────

/**
 * `{ route, ready?, notices?, api? }`, in the sidebar's order: Home,
 * Pipeline, Enhanced, Creative, Amplify, Spotlight, Platform. `route` is the
 * Page's own address in the nav registry. The Dashboard, the Review Queue
 * and Health are given no records, so they are scanned as they look with
 * nothing stored and the scan waits only for their heading (records for
 * them are ticket #2041).
 */
export const SCANNED_ADMIN_PAGES = Object.freeze([
  { route: '/admin' },
  { route: '/admin/review-queue' },
  LABS_PAGE,
  AI_ENGINE_PAGE,
  CALENDAR_PAGE,
  CERTIFICATIONS_PAGE,
  { route: '/admin/health' },
]);

/** What the pretend API answers on one scanned Page: the shell's answers, then the Page's own. */
export function apiAnswersFor(page) {
  return { ...SHELL_API, ...page.api };
}
