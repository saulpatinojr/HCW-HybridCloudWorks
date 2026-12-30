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
 * exception is the five AI providers on the AI engine, which carry their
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
 * with a single entry, the AI engine was counted clean while its switches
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

import { VAULT } from '../../src/components/admin/agent-vault/fixture.js';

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
 * buttons of the side bar. The owner does not normally see that notice. This is
 * the answer for "no alerts", so each Page is scanned as the owner sees it.
 * Nothing under the notice was being skipped (each Page simply had three
 * more pieces of text checked: the sentence and the two buttons). The price
 * is that the notice itself is no longer checked on any Page.
 */
const noAlerts = () => ({ today: dayFromNow(0), alerts: [] });

const SHELL_API = Object.freeze({ 'cms/calendar-alerts': noAlerts });

// ── Home ───────────────────────────────────────────────────────────────────

/** One content type's buckets in the stats document (useDashboardCounts.js). */
const typeStats = (needsReview, inProgress, published) => ({
  needsReview,
  inProgress,
  published,
  total: needsReview + inProgress + published,
});

/**
 * The pipeline counts: some of every type, and some rejected, so the Rejected
 * tile draws in its "something to act on" colour with its note. The shell's
 * sidebar badges read the same answer, so they show counts on this Page.
 */
const DASHBOARD_SNAPSHOT = {
  stats: {
    blog: typeStats(4, 3, 12),
    news: typeStats(1, 0, 2),
    architecture: typeStats(2, 1, 5),
    framework: typeStats(1, 2, 3),
    coder_corner: typeStats(0, 1, 4),
    rejected: 2,
  },
  readyToPublish: 2,
};

/** One row of "Needs a decision" (functions/src/lib/decision-center.js). */
const decision = (id, category, kind, stage, title, hoursWaiting, extra = {}) => ({
  id,
  category,
  kind,
  stage,
  title,
  priority: 'normal',
  detail: '',
  waitingSince: hoursAgo(hoursWaiting),
  href: '/admin',
  ...extra,
});

/** A content item, which opens at its stage through the content link (lib/itemLinks.js). */
const contentDecision = (id, kind, status, title, hoursWaiting, extra = {}) =>
  decision(`content:${id}`, 'queues', kind, 'review', title, hoursWaiting, {
    status,
    source: { collection: 'content', id, Live: false },
    ...extra,
  });

/** A high and a low priority (each has its own chip), a detail line, and every tab but one. */
const DECISIONS = [
  contentDecision('example-1', 'blog', 'in_review', 'Example article sent to review', 3),
  contentDecision('example-2', 'framework', 'in_review', 'Example framework', 30, {
    category: 'frameworks',
    priority: 'low',
  }),
  decision('alert:example', 'governance', 'alert', 'acknowledge', 'Example workflow alert', 50, {
    priority: 'high',
    detail: 'Example detail line.',
    href: '/admin/health?tab=alerts',
  }),
  decision('newsletter:example', 'pipelines', 'newsletter', 'approval', 'Example issue', 8, {
    href: '/admin/newsletter-hub?tab=newsletter',
  }),
];

/** One source row; a full read window draws "Showing the newest items", a role limit its note. */
const decisionSource = (id, label, category, extra = {}) => ({
  id,
  label,
  category,
  count: 1,
  truncated: false,
  restricted: false,
  error: null,
  ...extra,
});

const decisionCenter = () => ({
  success: true,
  items: DECISIONS,
  counts: { all: 4, frameworks: 1, queues: 1, pipelines: 1, governance: 1, other: 0 },
  sources: [
    decisionSource('review-queue', 'Review queue', 'queues', { truncated: true }),
    decisionSource('frameworks', 'Frameworks awaiting review', 'frameworks'),
    decisionSource('newsletters', 'Newsletter issues', 'pipelines'),
    decisionSource('workflow-alerts', 'Open workflow alerts', 'governance'),
    decisionSource('cost', 'Cost warnings', 'governance', { count: 0, restricted: true }),
  ],
  errors: [],
});

const DASHBOARD_PAGE = {
  route: '/admin',
  ready: [
    'a[aria-label="Rejected: 2"]', // getAdminDashboardSnapshot
    'ul[aria-label="Waiting for you"] li:has-text("Example workflow alert")', // getDecisionCenter
  ],
  api: {
    getAdminDashboardSnapshot: DASHBOARD_SNAPSHOT,
    getDecisionCenter: decisionCenter,
  },
};

// ── Pipeline: Review queue ───────────────────────────────────────────────────

/**
 * One item waiting for review. No cover picture, so the card draws its grey
 * "no hero image yet" box and the browser fetches nothing from outside.
 */
const queueItem = (id, title, hoursOld, extra = {}) => ({
  id,
  Title: title,
  Summary: `Example summary of ${title.toLowerCase()}.`,
  contentStatus: 'in_review',
  type: 'blog',
  'Cloud Provider': 'Azure',
  category: 'Example category',
  sourceUrl: `https://example.com/${id}`,
  publishedAt: hoursAgo(hoursOld),
  wordCount: 900,
  readTime: '4 min',
  ...extra,
});

/**
 * Every chip a card can carry on the default filter (Needs review): each
 * source badge, a publish target, a forge grade, and a "sent from" chip back
 * to the Certifications record that started the piece.
 */
const QUEUE_ITEMS = [
  queueItem('example-q1', 'Example feed article', 5, { source: 'rss' }),
  queueItem('example-q2', 'Example pasted article', 30, {
    source: 'manual_url',
    contentStatus: 'inspected',
    publishTarget: 'blog',
  }),
  queueItem('example-q3', 'Example forged article', 50, {
    source: 'forge-url',
    contentStatus: 'forge_ready',
    forgeGrade: { overall: 86 },
  }),
  queueItem('example-q4', 'Example piece from a certification', 70, {
    source: 'repo',
    contentStatus: 'draft',
    kind: 'article',
    originRef: {
      page: 'certifications',
      id: 'cert-example-1',
      label: 'Example Certification: Architect',
    },
  }),
];

/** The forged-today meter in the header: two of a daily limit of five. */
const forgeConfig = () => ({
  ok: true,
  stats: { today: { date: dayFromNow(0), forged: 2 } },
  prompts: { autoForge: { enabled: true, dailyLimit: 5 } },
});

const REVIEW_QUEUE_PAGE = {
  route: '/admin/review-queue',
  ready: [
    'h3:has-text("Example piece from a certification")', // getQueueSnapshot: an item's card
    'span:has-text("Forged today: 2/5")', // getForgeConfig: the header's meter
  ],
  api: {
    getQueueSnapshot: { items: QUEUE_ITEMS, totalCount: QUEUE_ITEMS.length },
    getForgeConfig: forgeConfig,
  },
};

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

// ── AI: AI engine ────────────────────────────────────────────────────────────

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
  ['cfp-deadline', 'deadline', 'Example talk: proposals close', 12],
  ['newsletter', 'scheduled', 'Example issue 2', 16, 8],
  ['speaking', 'approved', 'Example talk', 18, 14],
  ['opportunity', 'pending', 'Example talk applied for', 20],
  ['booking', 'booked', '30 minutes meeting: Example Guest', 20, 11],
  ['exam', 'booked', 'Example exam', 21, 9],
  ['voucher', 'deadline', 'Example voucher runs out', 22],
  ['attend', 'attending', 'Example event', 25],
  ['audio', 'scheduled', 'Example audio chapter', 19, 7],
  ['certification', 'deadline', 'Example Certification expires', 23],
  ['cert-retirement', 'deadline', 'Example Exam (EX-100) is retiring', 23],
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

const CALENDAR_PAGE = {
  route: '/admin/calendar',
  ready: [
    'button[data-kind="content"][data-status="failed"]', // cms/calendar: an item on the grid
    'button[data-kind="exam"]', // and one in a colour of its own
  ],
  api: {
    'cms/calendar': calendar,
    'cms/cert-plans': { exams: [], vouchers: [] },
    'cms/outlook-calendar': { ok: true, connection: null },
    'cms/work-bookings': {
      ok: true,
      bookings: {
        enabled: true,
        mailbox: 'owner@example.com',
        names: ['30 minutes meeting', '15 minutes meeting'],
        clientId: '00000000-0000-0000-0000-000000000001',
        status: 'connected',
        account: 'owner@example.com',
        connectedAt: '2027-01-04T15:00:00.000Z',
      },
    },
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

// ── Platform: Health ─────────────────────────────────────────────────────────

/** The content agent's block on Overview: a key in use, one switch off, two refusals. */
const healthAgent = () => ({
  id: 'koda',
  label: 'Koda',
  key: {
    present: true,
    active: true,
    createdAt: hoursAgo(24 * 30),
    rotatedAt: hoursAgo(24 * 10),
    revokedAt: null,
    lastUsedAt: hoursAgo(1),
    unavailable: false,
  },
  sectionsOff: [{ id: 'admin.example', label: 'Example section' }],
  denials: {
    since: hoursAgo(24),
    total: 2,
    byReason: [
      { reason: 'route-not-allowed', count: 1 },
      { reason: 'wrong-key', count: 1 },
    ],
    lastAt: hoursAgo(2),
    bounded: false,
    unavailable: false,
  },
  lastCheckedAt: hoursAgo(0.1),
});

/** Last night's export: complete, with one container missing, so its red line is drawn. */
const healthBackups = () => ({
  unavailable: false,
  lookbackDays: 7,
  runs: [{ runId: dayFromNow(0), mode: 'delta', complete: true }],
  lastCompleted: {
    runId: dayFromNow(0),
    mode: 'delta',
    complete: true,
    startedAt: hoursAgo(6),
    completedAt: hoursAgo(5.5),
    containerCount: 9,
    expectedCount: 10,
    authored: { expected: 8, present: 7, missing: ['example_records'] },
    watched: { container: 'example_records', present: false, docs: null, partitionKey: '/id' },
  },
  checkedAt: hoursAgo(0.2),
  lastCheckedAt: hoursAgo(0.1),
});

/** Overview's one read: every card with numbers, some of them asking for attention. */
const opsHealthSnapshot = () => ({
  success: true,
  readiness: { functionsConfigured: true, publishedItems: 14, missingSlugCount: 2, rssSources: 6 },
  digest: {
    digestDate: dayFromNow(0),
    totalQueued: 8,
    recentRssCount: 5,
    publishingOps: {
      status: 'degraded',
      due: 4,
      published: 3,
      skipped: 1,
      failed: 1,
      lastRunAt: hoursAgo(0.1),
    },
    publishingWatchdog: { overdueScheduledCount: 2, stagedTooLongCount: 1 },
  },
  alerts: [],
  operationalSignals: {
    queueBreachCount: 3,
    oldestStagedHours: 18,
    stagedWaitingCount: 4,
    openAlertAgeHours: 6,
    publishFailureCount: 1,
    orphanedGeneratedImages: 2,
    lastSchedulerSuccessAt: hoursAgo(0.1),
    failedJobsUnavailable: false,
    failedJobs: [
      {
        id: 'job-example-1',
        type: 'example-job',
        finishedAt: hoursAgo(3),
        error: 'Example failure: the step timed out.',
      },
    ],
    jobs24h: {
      since: hoursAgo(24),
      queued: 2,
      running: 1,
      succeeded: 7,
      failed: 1,
      other: 0,
      total: 11,
      unavailable: false,
    },
    lastCheckedAt: hoursAgo(0.1),
  },
  agents: [healthAgent()],
  backups: healthBackups(),
});

/** A stored result, as the server keeps one (health/probeStore.js). */
const storedResult = (status, summary, hours) => ({
  status,
  summary,
  checkedAt: hoursAgo(hours),
  checkedBy: 'pulse',
  durationMs: 120,
});

/** The pulse beat a minute ago, so the strip reads its time; three probes have results. */
const probeResults = () => ({
  results: {
    cosmos: storedResult('healthy', 'Example: the database answered.', 0.05),
    blob: storedResult('degraded', 'Example: one container was slow.', 0.05),
    'rss-fetch': storedResult('critical', 'Example: two feeds refused.', 0.05),
  },
  pulse: {
    lastBeatAt: hoursAgo(1 / 60),
    intervalMs: 5 * 60 * 1000,
    lateAfterMs: 15 * 60 * 1000,
    durationMs: 900,
    checks: 3,
    recorded: 3,
    failures: [],
  },
});

/** The yearly archive's state: switched off, so it says what stands in the way. */
const contentArchive = () => ({
  ok: true,
  setting: 'CONTENT_ARCHIVE_ENABLED',
  switchOn: false,
  jobBuilt: true,
  exportOn: true,
  progressKnown: true,
  lastArchive: null,
  run: null,
  year: new Date().getUTCFullYear(),
  archived: false,
  wouldStart: false,
  blockers: ['switch-off'],
  latest: null,
});

const HEALTH_PAGE = {
  route: '/admin/health',
  ready: [
    '[data-testid="content-agent-card"]', // getOpsHealthSnapshot
    '[data-testid="pulse-line"]:has-text("last beat")', // cms/health/probe-results
    '[data-testid="archive-switch"]', // cms/content-archive
  ],
  api: {
    getOpsHealthSnapshot: opsHealthSnapshot,
    'cms/health/probe-results': probeResults,
    'cms/content-archive': contentArchive,
  },
};

// ── Creative: Image gallery ──────────────────────────────────────────────────

const IMAGE_GALLERY_PAGE = {
  route: '/admin/image-gallery',
  ready: ['input[aria-label="Select Example cover"]'],
  api: {
    'cms/images': {
      items: ['Example cover', 'Example diagram'].map((title, index) => ({
        id: `example-${index}`,
        galleryCollection: 'curated_article_images',
        title,
        imageUrl: '',
        customTags: ['example'],
      })),
      total: 2,
      hasMore: false,
      facets: {},
    },
  },
};

// ── AI: Agent vault ──────────────────────────────────────────────────────────

const AGENT_VAULT_PAGE = {
  route: '/admin/agent-vault',
  ready: ['strong:has-text("Working on:")'],
  api: { 'cms/agent-notes': VAULT },
};

// ── The list ─────────────────────────────────────────────────────────────────

/**
 * `{ route, ready?, notices?, api? }`, in the sidebar's order: Home,
 * Pipeline, Enhanced, Creative, Amplify, Spotlight, AI, Platform. `route` is the
 * Page's own address in the nav registry. Every Page is given records
 * (the Dashboard, the Review queue and Health since #2041), so its tables
 * and chips are drawn and checked, not only its "nothing here yet" lines.
 */
export const SCANNED_ADMIN_PAGES = Object.freeze([
  DASHBOARD_PAGE,
  REVIEW_QUEUE_PAGE,
  LABS_PAGE,
  IMAGE_GALLERY_PAGE,
  CALENDAR_PAGE,
  CERTIFICATIONS_PAGE,
  AGENT_VAULT_PAGE,
  AI_ENGINE_PAGE,
  HEALTH_PAGE,
]);

/** What the pretend API answers on one scanned Page: the shell's answers, then the Page's own. */
export function apiAnswersFor(page) {
  return { ...SHELL_API, ...page.api };
}
