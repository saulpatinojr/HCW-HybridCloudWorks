/**
 * The Decision Center's sources outside `content` (#1013, #1014). One
 * source per kind of waiting decision, each a bounded and ordered read:
 *
 *   podcast-transcripts  pipelines   draft transcripts awaiting approval
 *   listen-and-learn     pipelines   chapters not published or archived
 *   newsletters          pipelines   issues to keep (Newsletter tab) or
 *                                    approve (Drafts tab), and rejected ones
 *   social               pipelines   captions never queued, failed posts,
 *                                    and posts Publer refused an edit for
 *   forge-queue          pipelines   Forge Studio Queue entries that failed
 *   workflow-alerts      governance  open workflow alerts (not acknowledged)
 *   unresolved-secrets   governance  Key Vault references that did not resolve
 *   cost                 governance  cost warnings: a budget past 75 %, credits
 *                                    running out, a renewal due (lib/cost)
 *   server-deploy        governance  server code on main not deployed yet
 *                                    (server-deploy/attention.js, #1971)
 *   reminders            other       reminders due today or overdue
 *   ambassador           other       application deadlines within two weeks
 *                                    or past, on an application still open
 *   cert-tracker         other       vouchers about to be lost unused, and
 *                                    portal checks due: the owner's alone
 *                                    (cert-tracker/decision-source.js, #2436)
 *
 * `role` is the role the source's own list route asks for. The Decision
 * Center answers a viewer (the dashboard's role), so an editor-only source is
 * left out of a viewer's answer rather than handed to them through a side
 * door; the answer says it was left out. An `ownerOnly` source is not even
 * named to anyone below its role.
 *
 * A container that is not provisioned yet reads as nothing waiting, as the
 * Calendar's collectors treat it.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isContainerMissing } from '../calendar/collectors.js';
import { getWorkflowAlertStatus } from '../ops-health.js';
import { splitUnresolved, unresolvedSecretNames } from '../secrets-health.js';
import { PROVIDED_ROWS, REMINDERS_CONFIG_ID, dateOnly, daysUntil, readStoredReminders } from '../reminders/settings.js';
import { STATUS as PODCAST_STATUS, TRANSCRIPT_CONTAINER } from '../podcast/store.js';
import { EPISODE_CONTAINER, STATUS as CHAPTER_STATUS } from '../listen-and-learn/publish.js';
import { isSoftDeleted } from '../listen-and-learn/handlers-shared.js';
import { CONTAINER as AMBASSADOR_CONTAINER } from '../ambassador/model.js';
import { isDueSoon } from '../ambassador/attention.js';
import { readAmbassadorAttention } from '../ambassador/attention-read.js';
import { certTrackerDecisions } from '../cert-tracker/decision-source.js';
import { QUEUE_DOC_TYPE } from '../content/forge-studio/queue.js';
import { decisionItem, fromTs, text } from './items.js';
import { readLedger } from '../cost/ledger-store.js';
import { buildSummary, readSnapshot } from '../cost/snapshot.js';
import { notable } from '../cost/signals.js';
import { SERVER_DEPLOY_WATCH_DOC_ID, serverDeployAttention } from '../server-deploy/attention.js';
import { readServerDeployRecord } from '../server-deploy/reminder-rows.js';
import {
  SECURITY_FINDINGS_HREF,
  SECURITY_FINDINGS_WATCH_DOC_ID,
  attentionOf,
  attentionTitle,
  readSecurityFindingsRecord,
} from '../security-findings/watch.js';
import { COST_ALERTS_HREF } from './links.js';
import {
  FORGE_QUEUE_HREF,
  SOCIAL_QUEUE_HREF,
  UNRESOLVED_SECRETS_HREF,
  alertHref,
  chapterHref,
  newsletterIssueHref,
  reminderHref,
  socialComposeHref,
  transcriptHref,
} from './links.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Rows from a container that may not exist yet: none, rather than an error. */
async function rowsOrNone(read) {
  try {
    return (await read()) || [];
  } catch (error) {
    if (isContainerMissing(error)) return [];
    throw error;
  }
}

/** A source over one windowed read: `limit` rows, each made an item (or null to skip). */
function windowSource({ id, label, category, role = 'editor', limit, read, toItem }) {
  return Object.freeze({
    id,
    label,
    category,
    role,
    async collect(ctx) {
      const rows = await rowsOrNone(() => read(ctx, limit));
      const items = rows.map((row) => toItem(row, ctx)).filter(Boolean);
      return { items, truncated: rows.length >= limit };
    },
  });
}

// ── podcast transcripts ──────────────────────────────────────────────────────

/** Every transcript document carries `generatedAt` (podcast/handlers.js LIST_QUERY orders by it). */
const podcastTranscripts = windowSource({
  id: 'podcast-transcripts',
  label: 'Podcast transcripts awaiting approval',
  category: 'pipelines',
  limit: 50,
  read: ({ store }, limit) =>
    store.queryDocs(
      TRANSCRIPT_CONTAINER,
      `SELECT TOP ${limit} c.id, c.title, c.status, c.generatedAt, c.sourceKind, c.sourceTitle, c.audioError FROM c WHERE c.status = @status ORDER BY c.generatedAt DESC`,
      [{ name: '@status', value: PODCAST_STATUS.draft }]
    ),
  toItem: (row) =>
    decisionItem({
      id: `transcript:${row.id}`,
      category: 'pipelines',
      kind: 'transcript',
      title: row.title || row.sourceTitle || row.id,
      stage: 'approval',
      status: row.status,
      waitingSince: row.generatedAt,
      priority: row.audioError ? 'high' : 'normal',
      href: transcriptHref(row.id),
      source: { collection: TRANSCRIPT_CONTAINER, id: row.id },
      detail: row.audioError ? `Audio failed: ${row.audioError}` : row.sourceTitle || row.sourceKind,
    }),
});

// ── Listen & Learn ───────────────────────────────────────────────────────────

/** A chapter is on the Review tab until it is published or archived (SetEpisodesTab.jsx). */
const listenAndLearn = windowSource({
  id: 'listen-and-learn',
  label: 'Listen & Learn chapters awaiting review',
  category: 'pipelines',
  limit: 50,
  read: ({ store }, limit) =>
    store.queryDocs(
      EPISODE_CONTAINER,
      `SELECT TOP ${limit} c.id, c.setId, c.provider, c.examCode, c.title, c.areaName, c.status, c.generatedAt, c.updatedAt, c.lastError, c.audioError, c.softDeletedAt, c.softDeleteExpiresAt, c._ts FROM c WHERE NOT ARRAY_CONTAINS(@settled, c.status) ORDER BY c._ts DESC`,
      [{ name: '@settled', value: [CHAPTER_STATUS.published, CHAPTER_STATUS.archived] }]
    ),
  toItem: (row) => {
    if (isSoftDeleted(row)) return null;
    const failed = row.status === CHAPTER_STATUS.failed;
    const problem = row.lastError || row.audioError;
    return decisionItem({
      id: `chapter:${row.setId}/${row.id}`,
      category: 'pipelines',
      kind: 'chapter',
      title: row.title || row.areaName || row.id,
      stage: failed ? 'retry' : 'review',
      status: row.status || CHAPTER_STATUS.draft,
      waitingSince: row.updatedAt || row.generatedAt || fromTs(row._ts),
      priority: failed ? 'high' : 'normal',
      href: chapterHref(row),
      source: { collection: EPISODE_CONTAINER, id: row.id, setId: row.setId || null },
      detail: [row.examCode, problem ? text(problem, 160) : ''].filter(Boolean).join(' · '),
    });
  },
});

// ── newsletter ───────────────────────────────────────────────────────────────

/**
 * Where an issue waits (components/admin/newsletter/issuesModel.js IN_VIEW): a
 * kept draft is approved on Drafts; an unkept draft or a rejected issue is
 * kept or deleted on the Newsletter tab.
 */
function newsletterPlace(row) {
  if (row.status === 'draft' && row.savedAt) {
    return { tab: 'drafts', stage: 'approval', since: row.savedAt };
  }
  if (row.status === 'rejected') {
    return { tab: 'newsletter', stage: 'rejected', since: row.rejectedAt || row.updatedAt };
  }
  return { tab: 'newsletter', stage: 'keep', since: row.createdAt };
}

/**
 * Ordered by `_ts`, the last write, not `createdAt` (review of #1021): an
 * issue waits from `savedAt` or `rejectedAt` as often as from `createdAt`,
 * and a keep or a reject is a write, so an issue just kept or rejected is in
 * the window however old it is. The items are sorted by waiting time after.
 */
const newsletters = windowSource({
  id: 'newsletters',
  label: 'Newsletter issues awaiting a decision',
  category: 'pipelines',
  limit: 25,
  read: ({ store }, limit) =>
    store.queryDocs(
      'newsletters',
      `SELECT TOP ${limit} c.id, c.status, c.subject, c.savedAt, c.createdAt, c.updatedAt, c.rejectedAt, c.periodStart, c.periodEnd FROM c WHERE c.kind = 'weekly_issue' AND (c.status = 'draft' OR c.status = 'rejected') ORDER BY c._ts DESC`,
      []
    ),
  toItem: (row) => {
    const place = newsletterPlace(row);
    return decisionItem({
      id: `newsletter:${row.id}`,
      category: 'pipelines',
      kind: 'newsletter',
      title: row.subject || `Issue ${String(row.id).replace('issue-', '')}`,
      stage: place.stage,
      status: row.status,
      waitingSince: place.since || row.createdAt,
      href: newsletterIssueHref(row.id, place.tab),
      source: { collection: 'newsletters', id: row.id },
      detail: row.periodStart && row.periodEnd ? `${row.periodStart} to ${row.periodEnd}` : '',
    });
  },
});

// ── social ───────────────────────────────────────────────────────────────────

/**
 * What a social post is waiting on. A draft is a caption the auto-poster wrote
 * while Publer was not configured (triggers/social-caption-trigger.js); a
 * failed one never went out. Both are composed again for their article. A
 * sync failure is a scheduled post Publer refused an edit for, which the
 * Queue tab shows as "Sync failed". A draft the Agentic AI worker wrote
 * (`source: 'agentic'`, ADR 0052) is a caption ready to schedule, so it is
 * named that way; it is the same row, never a second item.
 */
function socialPlace(row) {
  if (row.status === 'draft' && row.source === 'agentic') {
    return { stage: 'ready to schedule', href: socialComposeHref(row.contentId), detail: AGENTIC_DRAFT_DETAIL };
  }
  if (row.status === 'draft') return { stage: 'compose', href: socialComposeHref(row.contentId) };
  if (row.status === 'failed') return { stage: 'retry', href: socialComposeHref(row.contentId) };
  return { stage: 'sync failed', href: SOCIAL_QUEUE_HREF };
}

const AGENTIC_DRAFT_DETAIL = 'Caption draft from Agentic AI (local), ready to schedule';

const social = windowSource({
  id: 'social',
  label: 'Social posts needing attention',
  category: 'pipelines',
  limit: 50,
  read: ({ store }, limit) =>
    store.queryDocs(
      'social_posts',
      `SELECT TOP ${limit} c.id, c.caption, c.status, c.source, c.syncStatus, c.syncError, c.contentId, c.createdAt, c._ts FROM c WHERE c.status = 'draft' OR c.status = 'failed' OR (c.syncStatus = 'failed' AND c.status != 'published') ORDER BY c._ts DESC`,
      []
    ),
  toItem: (row) => {
    const place = socialPlace(row);
    return decisionItem({
      id: `social:${row.id}`,
      category: 'pipelines',
      kind: 'social',
      title: row.caption || 'Social post',
      stage: place.stage,
      status: row.syncStatus === 'failed' ? 'sync_failed' : row.status,
      waitingSince: row.createdAt || fromTs(row._ts),
      priority: row.status === 'draft' ? 'normal' : 'high',
      href: place.href,
      source: { collection: 'social_posts', id: row.id, contentId: row.contentId || null },
      detail: row.syncError || place.detail || '',
    });
  },
});

// ── Forge Studio Queue ───────────────────────────────────────────────────────

/** A failed entry waits for Save again or removal (content/forge-studio/queue.js). */
const forgeQueue = windowSource({
  id: 'forge-queue',
  label: 'Forge Studio Queue entries that failed',
  category: 'pipelines',
  limit: 50,
  read: ({ store }, limit) =>
    store.queryDocs(
      'admin_config',
      `SELECT TOP ${limit} c.id, c.url, c.title, c.status, c.error, c.updatedAt, c._ts FROM c WHERE c.docType = @docType AND c.status = 'failed' ORDER BY c._ts DESC`,
      [{ name: '@docType', value: QUEUE_DOC_TYPE }],
      { partitionKey: ADMIN_CONFIG_PARTITION }
    ),
  toItem: (row) =>
    decisionItem({
      id: `forge-queue:${row.id}`,
      category: 'pipelines',
      kind: 'forge_queue',
      title: row.title || row.url,
      stage: 'retry',
      status: row.status,
      waitingSince: row.updatedAt || fromTs(row._ts),
      priority: 'high',
      href: FORGE_QUEUE_HREF,
      source: { collection: 'admin_config', id: row.id },
      detail: row.error || '',
    }),
});

// ── governance ───────────────────────────────────────────────────────────────

/** The words an alert type is stored as, for a reader. */
const humanize = (value) => text(String(value || 'workflow alert').replace(/_/g, ' '));

/**
 * Open alerts: the status the Health Hub's Alerts tab files them under (no
 * status, or `open`). Acknowledging one moves it to `acknowledged`.
 */
const workflowAlerts = windowSource({
  id: 'workflow-alerts',
  label: 'Open workflow alerts',
  category: 'governance',
  role: 'viewer',
  limit: 50,
  read: ({ store }, limit) =>
    store.queryDocs(
      'workflow_alerts',
      `SELECT TOP ${limit} c.id, c.alertType, c.source, c.severity, c.status, c.active, c.message, c.firstSeenAt, c.updatedAt, c._ts FROM c WHERE NOT IS_DEFINED(c.status) OR IS_NULL(c.status) OR c.status = 'open' ORDER BY c._ts DESC`,
      []
    ),
  toItem: (row) => {
    if (getWorkflowAlertStatus(row) !== 'open') return null;
    return decisionItem({
      id: `alert:${row.id}`,
      category: 'governance',
      kind: 'alert',
      title: humanize(row.alertType),
      stage: 'acknowledge',
      status: 'open',
      waitingSince: row.firstSeenAt || row.updatedAt || fromTs(row._ts),
      priority: row.severity === 'critical' ? 'high' : 'normal',
      href: alertHref(row.id),
      source: { collection: 'workflow_alerts', id: row.id },
      detail: [row.source, row.message].filter(Boolean).join(' · '),
    });
  },
});

/**
 * Key Vault references this worker could not resolve (secrets-health.js). The
 * names are what the Health Hub's Overview already shows its viewers; the
 * anonymous /api/health gets the count only.
 *
 * Since #1516 the two kinds are worded the way the Health page words them
 * (#1512). A name on the expected list (expected-unresolved.js) is a decision
 * waiting on the owner, so it stays here, low priority, with its reason as
 * the detail. Any other name is a fault, high priority.
 */
const unresolvedSecrets = Object.freeze({
  id: 'unresolved-secrets',
  label: 'Key Vault references not resolving',
  category: 'governance',
  role: 'viewer',
  async collect({ env }) {
    const { expected, unexpected } = splitUnresolved(unresolvedSecretNames(env));
    const item = (name, fields) =>
      decisionItem({
        id: `secret:${name}`,
        category: 'governance',
        kind: 'secret',
        stage: 'configure',
        status: 'unresolved',
        href: UNRESOLVED_SECRETS_HREF,
        source: { collection: 'app_settings', id: name },
        ...fields,
      });
    const items = [
      ...unexpected.map((name) =>
        item(name, {
          title: `${name} is not resolving its Key Vault reference`,
          priority: 'high',
          detail: 'Not on the expected list: the feature that reads it is switched off until the reference resolves.',
        })
      ),
      ...expected.map(({ name, reason }) =>
        item(name, {
          title: `${name} is unresolved on purpose, waiting on you`,
          priority: 'low',
          detail: reason,
        })
      ),
    ];
    return { items, truncated: false };
  },
});

// ── cost ─────────────────────────────────────────────────────────────────────

/**
 * The Cost page's warning and critical signals (ADR 0039), from the stored
 * snapshot and the ledger: two point reads, nothing live. Editor, like the
 * page: what the platform costs is not a viewer's read.
 */
const cost = Object.freeze({
  id: 'cost',
  label: 'Cost warnings',
  category: 'governance',
  role: 'editor',
  async collect({ store, now }) {
    const [snapshot, ledger] = await Promise.all([readSnapshot(store), readLedger(store)]);
    const at = now();
    const summary = buildSummary({ snapshot, ledger, now: at });
    const items = notable(summary.signals).map((signal) =>
      decisionItem({
        id: `cost:${signal.id}`,
        category: 'governance',
        kind: 'cost',
        title: signal.title,
        stage: 'review',
        status: signal.severity,
        waitingSince: snapshot?.notified?.[signal.id] || summary.readAt || at,
        priority: signal.severity === 'critical' ? 'high' : 'normal',
        href: signal.href || COST_ALERTS_HREF,
        source: { collection: 'admin_config', id: 'cost_snapshot', signal: signal.id },
        detail: signal.detail,
      })
    );
    return { items, truncated: false };
  },
});

// ── server deploy ────────────────────────────────────────────────────────────

/**
 * Server code on main that the last successful server deploy did not include
 * (#1971), from the one list the Telegram reminder also reads
 * (server-deploy/attention.js): one point read of the hourly read's record,
 * nothing live. Shown from the moment the merge is seen, where the Telegram
 * row is said the next morning. Its link is the deploy workflow's page on
 * GitHub, where the owner starts and approves the deploy; the Dashboard
 * opens that one outside address (frontend/src/lib/itemLinks.js).
 */
const serverDeploy = Object.freeze({
  id: 'server-deploy',
  label: 'Server deploy waiting',
  category: 'governance',
  role: 'editor',
  async collect({ store, now }) {
    const record = await readServerDeployRecord(store);
    const items = serverDeployAttention(record, now().getTime()).map((item) =>
      decisionItem({
        id: `server_deploy:${item.key}`,
        category: 'governance',
        kind: 'server_deploy',
        title: item.title,
        stage: 'deploy',
        status: 'pending',
        waitingSince: item.since,
        priority: item.high ? 'high' : 'normal',
        href: item.href,
        source: { collection: 'admin_config', id: SERVER_DEPLOY_WATCH_DOC_ID },
        detail: item.detail,
      })
    );
    return { items, truncated: false };
  },
});

// ── security findings ────────────────────────────────────────────────────────

/**
 * Aikido's open findings, as the security findings watch last stored them
 * (security-findings/watch.js): one item while critical, high or past-due
 * findings are open, opening the Health page's Security findings tab. Counts
 * only; the findings themselves stay on that tab and in Aikido.
 */
const securityFindings = Object.freeze({
  id: 'security-findings',
  label: 'Security findings open',
  category: 'governance',
  role: 'editor',
  async collect({ store }) {
    const record = await readSecurityFindingsRecord(store);
    if (!record || !attentionOf(record).needed) return { items: [], truncated: false };
    const failed = record.ok === false;
    const item = decisionItem({
      id: 'security_findings:aikido',
      category: 'governance',
      kind: 'security_findings',
      title: attentionTitle(record),
      stage: 'review',
      status: 'open',
      waitingSince: record.attentionSince || record.readAt || null,
      priority: attentionOf(record).critical > 0 ? 'high' : 'normal',
      href: SECURITY_FINDINGS_HREF,
      source: { collection: 'admin_config', id: SECURITY_FINDINGS_WATCH_DOC_ID },
      detail: failed ? `The last read failed (HTTP ${record.status}); these counts are from ${record.readAt}.` : `${record.total} open in all.`,
    });
    return { items: [item], truncated: false };
  },
});

// ── reminders ────────────────────────────────────────────────────────────────

const OWN_SOURCE_PREFIXES = PROVIDED_ROWS.filter((p) => p.ownDashboardSource).map((p) => p.prefix);
const hasOwnDashboardSource = (reminder) =>
  typeof reminder?.id === 'string' && OWN_SOURCE_PREFIXES.some((prefix) => reminder.id.startsWith(prefix));

/** Due today or overdue and not done: the reminders the daily Telegram check is saying now. */
const reminders = Object.freeze({
  id: 'reminders',
  label: 'Reminders due or overdue',
  category: 'other',
  role: 'editor',
  async collect({ store, now }) {
    const doc = await store.readDoc('admin_config', REMINDERS_CONFIG_ID, ADMIN_CONFIG_PARTITION);
    const today = dateOnly(now());
    const items = readStoredReminders(doc)
      // Rows a Page keeps for items it already lists here itself (Ambassador's)
      // are skipped, so one date is not shown twice.
      .reminders.filter((reminder) => !hasOwnDashboardSource(reminder))
      .map((reminder) => ({ reminder, days: daysUntil(reminder.dueDate, today) }))
      .filter(({ reminder, days }) => !reminder.done && days !== null && days <= 0)
      .map(({ reminder, days }) =>
        decisionItem({
          id: `reminder:${reminder.id}`,
          category: 'other',
          kind: 'reminder',
          title: reminder.title,
          stage: days < 0 ? 'overdue' : 'due',
          status: days < 0 ? 'overdue' : 'due',
          waitingSince: `${reminder.dueDate}T00:00:00.000Z`,
          priority: days < 0 ? 'high' : 'normal',
          href: reminderHref(reminder.id),
          source: { collection: 'admin_config', id: REMINDERS_CONFIG_ID, reminderId: reminder.id },
          detail: reminder.notes,
        })
      );
    return { items, truncated: false };
  },
});

// ── ambassador ───────────────────────────────────────────────────────────────

/**
 * Ambassador's deadlines and upkeep (#1886), from the one list the Telegram
 * reminders also read (ambassador/attention.js): each item is shown from the
 * program's own lead time (Settings: days before a deadline, days before a
 * renewal) rather than a fixed window, an application's title names its
 * program, a deleted application is not shown, and a held membership whose
 * quarter (or year) has an activity requirement not yet met is shown until it
 * is met.
 */
function ambassadorDecision(item) {
  const dueMs = Date.parse(`${item.due}T00:00:00.000Z`);
  return decisionItem({
    id: `ambassador:${item.key}`,
    category: 'other',
    kind: 'ambassador',
    title: item.title,
    stage: item.kind === 'upkeep' ? 'upkeep' : 'deadline',
    status: item.status || (item.kind === 'upkeep' ? 'not-yet-met' : ''),
    // It became a decision when it came inside its lead time, not on the day
    // itself: a deadline next week must not sort as the newest arrival.
    waitingSince: new Date(dueMs - item.leadDays * DAY_MS).toISOString(),
    priority: item.daysLeft <= 3 ? 'high' : 'normal',
    href: item.href,
    source: {
      collection: AMBASSADOR_CONTAINER,
      id: item.recordId,
      ...(item.field ? { deadline: item.field } : { upkeep: item.due }),
    },
    detail:
      item.detail ||
      (item.daysLeft < 0 ? `${-item.daysLeft} days past` : `Due ${item.due}`),
  });
}

const ambassador = Object.freeze({
  id: 'ambassador',
  label: 'Ambassador deadlines and upkeep',
  category: 'other',
  role: 'editor',
  async collect({ store, now }) {
    const { items, truncated } = await readAmbassadorAttention(store, dateOnly(now()));
    return { items: items.filter(isDueSoon).map(ambassadorDecision), truncated };
  },
});

export const OTHER_SOURCES = Object.freeze([
  podcastTranscripts,
  listenAndLearn,
  newsletters,
  social,
  forgeQueue,
  workflowAlerts,
  unresolvedSecrets,
  cost,
  serverDeploy,
  securityFindings,
  reminders,
  ambassador,
  certTrackerDecisions,
]);
