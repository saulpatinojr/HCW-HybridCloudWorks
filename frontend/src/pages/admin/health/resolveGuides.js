/**
 * How to resolve what a Health card shows (owner request 2026-12-23): the rows of the box at the
 * bottom of each card.
 *
 * A row that a check on the Checks tab already covers takes its fix and its link from that check,
 * so a fix is written once. Its status is the check's verdict on what this page has read (`judge`
 * in HealthPage), the same reading the card is drawn from, and never a newer stored result: the box
 * must not say "nothing to fix" under a card that says Degraded. Only what no check covers (a
 * missing slug, a failed job, an old alert) is written here.
 *
 * A row is `{ id, label, status, fix, links, checkId? }`. `links` are `{ to, label }` for a page of
 * the admin and `{ href, label }` for anything else.
 */
import { pulseStatus, toSystemStatus } from '@/lib/status';
import { LINK_PARAMS, contentItemHref } from '@/lib/itemLinks';
import { PROBES } from './probeRegistry';
import { ALERTS, LIVE_PAGES } from './probeKit';
import { alertAgeStatus, stagedAgeStatus } from './signalParts';

const PUBLISH = { to: '/admin/publish', label: 'Publish' };
const CALENDAR = { to: '/admin/calendar', label: 'Calendar' };
const runbook = (slug, label) => ({
  href: `https://docs.hybridcloudworks.com/runbooks/${slug}/`,
  label,
});
const ALERTING_RUNBOOK = runbook('alerting-and-support', 'Alerting runbook');
const EXPORT_RUNBOOK = runbook('cosmos-restore', 'Cosmos restore runbook');

/** The Checks tab with one check marked and scrolled to. */
export const checkHref = (id) =>
  `/admin/health?tab=checks&${LINK_PARAMS.check}=${encodeURIComponent(id)}`;

const isProblem = (status) => ['offline', 'critical', 'degraded'].includes(status);

/** A row drawn from a check; `over` replaces what reads wrongly away from the Checks tab. */
function fromCheck(id, judge, over = {}) {
  const probe = PROBES.find((entry) => entry.id === id);
  if (!probe) throw new Error(`resolveGuides: no check '${id}'`);
  const docs = probe.docs ? [probe.docs] : [];
  return {
    id,
    checkId: id,
    label: probe.label,
    status: toSystemStatus(judge(probe)?.status).id,
    fix: probe.action,
    links: [probe.href, ...docs],
    ...over,
  };
}

const ownRow = (id, label, failing, fix, links) => ({
  id,
  label,
  status: failing ? 'degraded' : 'healthy',
  fix,
  links,
});

/**
 * The digest the 07:00 UTC timer writes. Other timers write to the same day's record first, so
 * only `totalQueued` shows that this one ran; before 08:00 a day without it is on time.
 */
function digestStatus(digest, now) {
  if (!digest?.digestDate) return 'unknown';
  const today = new Date(now).toISOString().slice(0, 10);
  if (digest.digestDate === today && digest.totalQueued !== undefined) return 'healthy';
  return new Date(now).getUTCHours() < 8 ? 'healthy' : 'degraded';
}

export function readinessGuides({ readiness, digest }, judge, now = Date.now()) {
  return [
    fromCheck('runtime-config', judge),
    ownRow(
      'missing-slugs',
      'Missing slug signals',
      readiness.missingSlugCount > 0,
      'A slug is the last part of a page’s address. On Publish, press Slug on the piece’s row. A piece that is not live yet gets one when you publish it.',
      [PUBLISH, LIVE_PAGES]
    ),
    {
      id: 'reviewer-digest',
      checkId: 'reviewer-digest',
      label: 'Reviewer digest',
      status: digestStatus(digest, now),
      fix: 'It is written every day at 07:00 UTC. If today’s is missing after that, run Reviewer Digest from the Pipeline Smoke Tests card on Checks.',
      links: [],
    },
  ];
}

export function publishingGuides({ publishingWatchdog }, judge) {
  return [
    fromCheck('scheduled-publishing', judge, { links: [PUBLISH, ALERTS] }),
    ownRow(
      'published-not-live',
      'Published, not live',
      publishingWatchdog?.stagedTooLongCount > 0,
      'Publish the piece from Publish, or give it a date on Calendar. If it is not ready, open it and press Recall to Review Queue.',
      [PUBLISH, CALENDAR]
    ),
    fromCheck('publishing-failures', judge, {
      fix: 'Read the reason on the alert, fix the piece and publish it again. Then resolve the alert.',
      links: [ALERTS, PUBLISH],
    }),
  ];
}

export function signalGuides({ operationalSignals: signals }, judge) {
  const failedJobs = (signals.failedJobs || []).length || signals.jobs24h?.failed || 0;
  return [
    fromCheck('queue-sla', judge),
    ownRow(
      'waiting-to-go-live',
      'Waiting to go live',
      stagedAgeStatus(signals.oldestStagedHours) !== 'healthy',
      'These pieces are approved or published but not live. Publish them from Publish, or give them a date on Calendar.',
      [PUBLISH, CALENDAR]
    ),
    ownRow(
      'open-alert-age',
      'Open alert age',
      alertAgeStatus(signals.openAlertAgeHours) !== 'healthy',
      'Open the oldest alert, fix what it names, then resolve it with a short note.',
      [ALERTS]
    ),
    fromCheck('orphaned-images', judge),
    fromCheck('publishing-failures', judge, {
      fix: 'Read the reason on the alert, fix the piece and publish it again. Then resolve the alert.',
      links: [ALERTS, PUBLISH],
    }),
    ownRow(
      'failed-jobs',
      'Failed platform jobs',
      failedJobs > 0,
      'Read the error where Failed Platform Jobs is listed on this card, fix what it names, then start the job again from the Page it belongs to. A failed job stays on the list for up to 30 days, even after a later run succeeds.',
      [ALERTS, ALERTING_RUNBOOK]
    ),
    ownRow(
      'jobs-unread',
      'Jobs could not be counted',
      Boolean(signals.failedJobsUnavailable || signals.jobs24h?.unavailable),
      'Reload this page. If it stays, test Cosmos DB on Checks: the database did not answer.',
      [{ to: checkHref('cosmos'), label: 'Cosmos DB check' }]
    ),
    fromCheck('nightly-export', judge, {
      fix: 'Read what the Nightly export section above says is missing or late, then follow the runbook to read the run.',
      links: [EXPORT_RUNBOOK],
    }),
  ];
}

/** One agent key's row; the verdict is the card's own, because only Koda's key has a check. */
export function agentGuides(verdict, tab) {
  return [
    {
      id: 'agent-key',
      label: 'Agent key',
      status: toSystemStatus(verdict.status).id,
      fix: 'If the agent was refused, read the reason, then turn on the switch it needs, or leave it off if the refusal is right. If there is no key, or it was revoked, make a new one only if the agent should reach the site.',
      links: [{ to: tab.to, label: 'Key and switches' }],
    },
  ];
}

export function identityGuides(judge) {
  return [fromCheck('identity-token', judge)];
}

export function registryGuides(judge) {
  return [fromCheck('admin-registry', judge)];
}

export function labsGuides(judge) {
  return [
    fromCheck('labs-noop', judge, {
      fix: 'Unknown means it has not run yet: press Run authenticated probe above. If it fails, check on Labs that the lab agent is connected; a job left queued is named with its id.',
    }),
    fromCheck('labs-unauth', judge, {
      fix: 'Unknown means it has not run yet: press Run unauthenticated probe above. If the request is accepted, stop and check the route guard before anything else.',
    }),
  ];
}

/** What to do about each kind of workflow alert the server raises. */
const ALERT_GUIDES = Object.freeze({
  link_rot_detected: {
    fix: 'Open each address below. If they all work, resolve the alert.',
    links: [LIVE_PAGES, PUBLISH],
  },
  publishing_pipeline_stalled_items: {
    fix: 'Publish each piece below from Publish, or give it a new date on Calendar. If a published one is not ready, press Recall to Review Queue on its review page. A new alert is raised every six hours while pieces are stuck, so older ones can be resolved once the pieces have moved.',
    links: [PUBLISH, CALENDAR],
  },
  scheduled_publish_failures: {
    fix: 'Read the reason beside each piece below, fix it in the Editor and publish it again. Then resolve the alert.',
    links: [PUBLISH],
  },
});

const OTHER_ALERT = Object.freeze({
  fix: 'Read the full text under Sent to your phone on the Alerts tab, fix what it names, then resolve the alert with a short note.',
  links: [ALERTS, ALERTING_RUNBOOK],
});

/** An http(s) address, or null: a stored link is never trusted to be one. */
export function webAddress(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

const rows = (value) => (Array.isArray(value) ? value : []);

/** What to do about a link that is still broken, by whose page it is. */
const BROKEN_LINK_FIXES = [
  ['page', 'If one of your own pages does not open, check its address with Slug on Publish.'],
  [
    'source',
    'If another site’s page is gone, the Editor cannot change that address: check that the piece still stands without it, then resolve the alert.',
  ],
];

/** Only the advice for the kinds of link the alert names; both when it does not say, or lists only some. */
function brokenLinkFixes(alert) {
  const sample = rows(alert?.sampleBroken);
  if (Number(alert?.brokenCount) > sample.length) return BROKEN_LINK_FIXES.map(([, fix]) => fix);
  const kinds = new Set(sample.map((row) => row?.kind));
  const known = BROKEN_LINK_FIXES.filter(([kind]) => kinds.has(kind));
  return (known.length ? known : BROKEN_LINK_FIXES).map(([, fix]) => fix);
}

const editorItem = (id, note = '') => ({
  key: `piece-${id}`,
  label: String(id),
  to: contentItemHref({ id, contentStatus: 'approved' }),
  note,
});

const LINK_KINDS = { page: 'a page of this site', source: 'the source of a piece' };

const brokenItem = (row, index) => ({
  key: `link-${index}`,
  label: String(row.url),
  href: webAddress(row.url),
  note: [row.status ? `HTTP ${row.status}` : 'did not answer', LINK_KINDS[row.kind]]
    .filter(Boolean)
    .join(', '),
  piece: row.docId ? editorItem(row.docId).to : null,
});

/** How many things an alert is about; it carries a sample of them, never always all. */
const alertTotal = (alert) =>
  [
    alert.brokenCount,
    alert.overdueScheduledCount,
    alert.stagedTooLongCount,
    alert.failureCount,
  ].reduce((sum, count) => sum + (Number(count) || 0), 0);

/** The pieces and addresses an alert names, each with a link. */
function alertItems(alert) {
  return [
    ...rows(alert.sampleBroken)
      .filter((row) => row?.url)
      .map(brokenItem),
    ...[...rows(alert.sampleOverdueIds), ...rows(alert.sampleStagedIds)].map((id) =>
      editorItem(id)
    ),
    ...rows(alert.failures)
      .filter((row) => row?.contentId)
      .map((row) => editorItem(row.contentId, row.error ? String(row.error) : '')),
  ];
}

/** The most items one alert's box lists; the rest are counted, not dropped in silence. */
const ITEMS_SHOWN = 20;

/** How to resolve one workflow alert: `{ fix, links, items, more }`. */
export function alertGuide(alert) {
  const type = String(alert?.alertType ?? '');
  const guide = Object.hasOwn(ALERT_GUIDES, type) ? ALERT_GUIDES[type] : OTHER_ALERT;
  const all = alertItems(alert ?? {});
  const items = all.slice(0, ITEMS_SHOWN);
  const total = Math.max(all.length, alertTotal(alert ?? {}));
  const fix =
    type === 'link_rot_detected' ? [guide.fix, ...brokenLinkFixes(alert)].join(' ') : guide.fix;
  return { ...guide, fix, items, more: items.length ? total - items.length : 0 };
}

/** The archive card's row: a state that could not be read, or a dry run that stopped part-way. */
export function archiveGuides({ unread, stalled }) {
  return [
    {
      id: 'archive',
      label: 'Archive dry run',
      status: unread || stalled ? 'degraded' : 'healthy',
      fix: unread
        ? 'Press the refresh button on this card. If it still cannot be read, test Cosmos DB and Blob storage on Checks.'
        : 'If a dry run stopped part-way, press Dry run again; nothing is changed or deleted by it. The runbook explains each reason an archive could not start.',
      links: [
        ...(unread ? [{ to: '/admin/health?tab=checks', label: 'Checks' }] : []),
        runbook('content-archive', 'Archive runbook'),
      ],
    },
  ];
}

/**
 * The checks that give the Hub its word, when that word is a problem. None while the pulse is
 * late: the Hub is then Offline because nothing is re-checking, not because of any one check.
 */
export function hubCauses({ pulse, now }, hub, resolve, probes = PROBES) {
  if (!isProblem(hub) || pulseStatus(pulse, now) !== 'healthy') return [];
  return probes
    .filter((probe) => toSystemStatus(resolve(probe)?.status).id === hub)
    .map((probe) => ({ id: probe.id, label: probe.label, to: checkHref(probe.id) }));
}

/** Rows split into what needs fixing now, what has not been checked, and the rest. */
export function splitGuides(guides) {
  return {
    problems: guides.filter((row) => isProblem(row.status)),
    unchecked: guides.filter((row) => row.status === 'unknown'),
    fine: guides.filter((row) => row.status === 'healthy'),
  };
}
