/**
 * The Decision Center's pure half (#1013, #1014): its tabs, the words each
 * item's kind and stage are shown as, how long something has waited, and
 * where each source's full list lives. Everything here is a function of the
 * API's answer (POST getDecisionCenter, functions/src/lib/decision-center.js),
 * so it is tested without rendering.
 */

/** The query parameter that holds the selected tab, so Back from an item returns to it. */
export const DECISIONS_PARAM = 'decisions';

export const DECISION_TABS = Object.freeze([
  { id: 'all', label: 'Everything' },
  { id: 'frameworks', label: 'Frameworks' },
  { id: 'queues', label: 'Queues' },
  { id: 'pipelines', label: 'Pipelines' },
  { id: 'governance', label: 'Governance' },
  { id: 'other', label: 'Other actions' },
]);

export const DEFAULT_DECISION_TAB = 'all';

const TAB_IDS = new Set(DECISION_TABS.map((tab) => tab.id));

/** The tab a `?decisions=` value opens: its own, or Needs a decision. */
export const resolveDecisionTab = (value) => (TAB_IDS.has(value) ? value : DEFAULT_DECISION_TAB);

/** The items a tab lists, in the order the API sent (newest first). */
export const itemsForTab = (items, tab) =>
  tab === DEFAULT_DECISION_TAB ? items : items.filter((item) => item.category === tab);

/** Rows a tab shows before "Show all". */
export const VISIBLE_ROWS = 15;

/** What each item is, as a reader says it. A content item's kind is its content type. */
export const KIND_LABELS = Object.freeze({
  blog: 'Blog',
  news: 'News',
  architecture: 'Architecture',
  framework: 'Framework',
  coder_corner: 'Coder Corner',
  transcript: 'Podcast transcript',
  chapter: 'Listen & Learn chapter',
  newsletter: 'Newsletter issue',
  social: 'Social post',
  forge_queue: 'Forge Studio Queue entry',
  alert: 'Workflow alert',
  secret: 'App setting',
  reminder: 'Reminder',
  ambassador: 'Ambassador',
  // A Cost page warning: a budget, a credit balance or a renewal (ADR 0039).
  cost: 'Cost',
  // Server code on main not deployed yet (#1971).
  server_deploy: 'Server deploy',
  // Aikido's critical, high or past-due findings (security-findings/watch.js).
  security_findings: 'Security findings',
  // A voucher about to be lost unused, or a portal to check (#2436). Owner only.
  cert_tracker: 'Cert tracker',
});

/** Where each item waits. Content stages are lib/status.js's; the rest are the API's. */
export const STAGE_LABELS = Object.freeze({
  drafts: 'Drafts',
  review: 'Review',
  editor: 'Editor',
  publish: 'Ready to publish',
  live: 'Not live yet',
  off: 'Off the pipeline',
  approval: 'Awaiting approval',
  keep: 'Keep or delete',
  rejected: 'Rejected',
  retry: 'Failed, retry',
  compose: 'Compose',
  'ready to schedule': 'Ready to schedule',
  'sync failed': 'Sync failed',
  acknowledge: 'Acknowledge',
  configure: 'Configure',
  due: 'Due today',
  overdue: 'Overdue',
  deadline: 'Deadline',
  deploy: 'Run the deploy',
  check: 'Check the portal',
});

const humanize = (value) => {
  const words = String(value ?? '').replace(/_/g, ' ');
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
};

export const kindLabel = (kind) => KIND_LABELS[kind] ?? humanize(kind);
export const stageLabel = (stage) => STAGE_LABELS[stage] ?? humanize(stage);

const DAY = 1440;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A stretch of minutes in one unit, in words: "3 days", "5 hours", "12 minutes". */
function spanWords(mins) {
  if (mins < 60) return plural(Math.max(mins, 1), 'minute');
  if (mins < DAY) return plural(Math.floor(mins / 60), 'hour');
  return plural(Math.floor(mins / DAY), 'day');
}

/** "waiting 3 days", "waiting 5 hours", "due in 2 days", or '' with no time. */
export function waitingLabel(iso, nowMs = Date.now()) {
  const at = Date.parse(iso ?? '');
  if (!Number.isFinite(at)) return '';
  const diff = nowMs - at;
  const span = spanWords(Math.floor(Math.abs(diff) / 60000));
  return diff < 0 ? `due in ${span}` : `waiting ${span}`;
}

const NUMBER_WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** The heading of Home: how many things wait, a small number in words. */
export function waitingTitle(count) {
  if (!count) return 'You’re all caught up';
  if (count === 1) return 'One thing is waiting for you';
  return `${NUMBER_WORDS[count] || count} things are waiting for you`;
}

/** The line under it: how long the oldest has waited, or '' when none says. */
export function oldestLine(items, nowMs = Date.now()) {
  const times = items
    .map((item) => Date.parse(item.waitingSince ?? ''))
    .filter((at) => Number.isFinite(at) && at <= nowMs);
  if (times.length === 0) return '';
  const span = spanWords(Math.floor((nowMs - Math.min(...times)) / 60000));
  return times.length === 1 && items.length === 1
    ? `It came in ${span} ago.`
    : `The oldest came in ${span} ago.`;
}

/** The one button of a row: what pressing it lets you do, by where the item waits. */
const STAGE_VERBS = Object.freeze({
  review: 'Review',
  approval: 'Review',
  editor: 'Edit',
  publish: 'Publish',
  compose: 'Write',
  'ready to schedule': 'Schedule',
});
export const stageVerb = (stage) => STAGE_VERBS[stage] ?? 'Open';

/** The page holding each source's whole list, for "there are more" and "could not be read". */
export const SOURCE_PAGES = Object.freeze({
  'review-queue': '/admin/review-queue',
  frameworks: '/admin/frameworks',
  'coder-corner': '/admin/coder-corner',
  editor: '/admin/editor',
  'forge-ready': '/admin/review-queue?status=forge_ready',
  'publish-ready': '/admin/publish',
  'podcast-transcripts': '/admin/recording-hub?tab=transcripts',
  'listen-and-learn': '/admin/listen-and-learn?tab=review',
  newsletters: '/admin/newsletter-hub?tab=newsletter',
  social: '/admin/social-hub?tab=queue',
  'forge-queue': '/admin/forge-studio?tab=queue',
  'workflow-alerts': '/admin/health?tab=alerts',
  'unresolved-secrets': '/admin/health?tab=overview',
  cost: '/admin/cost?tab=alerts',
  // The item itself opens the deploy workflow on GitHub; its kept reminder
  // row, and the note on who keeps it, are on the Reminders tab.
  'server-deploy': '/admin/platform-settings?tab=reminders',
  'security-findings': '/admin/health?tab=security-findings',
  reminders: '/admin/platform-settings?tab=reminders',
  ambassador: '/admin/ambassador?tab=applications',
  'cert-tracker': '/admin/cert-tracker',
});

/** The source rows a tab speaks for: every row on Needs a decision, its own category's otherwise. */
export const sourcesForTab = (sources, tab) =>
  tab === DEFAULT_DECISION_TAB ? sources : sources.filter((row) => row.category === tab);

/** What an empty tab says, and where to go instead. */
export const EMPTY_TEXT = Object.freeze(
  Object.fromEntries(
    [
      [
        'all',
        'Nothing is waiting on you',
        'Review items, staged content, approvals, open alerts, due reminders and deadlines will appear here.',
      ],
      [
        'frameworks',
        'No framework is waiting for review',
        'A framework sent for review appears here until it is approved or rejected.',
      ],
      [
        'queues',
        'The queues are clear',
        'New imports, feed items, drafts sent to review and Editor work needing action appear here.',
      ],
      [
        'pipelines',
        'No pipeline is waiting on you',
        'Forge-ready drafts, staged content, transcripts, chapters, newsletter issues and failed posts appear here.',
      ],
      [
        'governance',
        'No open alert or setting needs attention',
        'Open workflow alerts, app settings whose Key Vault reference does not resolve, cost warnings and server changes waiting for a deploy appear here.',
      ],
      [
        'other',
        'No other action is due',
        'Coder Corner reviews, due reminders and Ambassador deadlines appear here.',
      ],
    ].map(([tab, title, description]) => [tab, { title, description }])
  )
);
