/**
 * Calendar collectors (ADR 0033 §4). Each source is ONE collector — a small
 * function over the store that answers calendar items for a window — so
 * adding a source is adding a collector to COLLECTORS and nothing else.
 *
 * The `ambassador` container may not be provisioned yet (ADR 0033 §6 item
 * 4); its collector treats "container not found" as "nothing there".
 */
import { toCalendarDate } from '../admin-crud/cert-values.js';
import { collectAttendEvents } from '../attend-events/collector.js';
import { collectAlerts } from '../calendar-alerts/collector.js';
import { collectCertPlans } from '../cert-plans/collector.js';
import { collectCertRetirements } from '../cert-retirements/collector.js';
import { collectTrackerDates } from '../cert-tracker/collector.js';
import { collectOpportunities } from '../community-days/collector.js';
import { collectRenewals } from '../cost/collector.js';
import { timedSpan } from '../wall-time.js';
import { collectBookings } from '../work-bookings/collector.js';
import { closingDate, effectiveDeadline } from '../ambassador/deadline.js';
import { isMemberFromStart } from '../ambassador/joining-rule.js';
import { ambassadorHref } from '../decision-center/links.js';
import {
  PER_SOURCE_LIMIT,
  dayParams,
  inWindow,
  item,
  itemsPerDate,
  rowsInWindow,
  text,
  toInstant,
  windowParams,
} from './items.js';

// ── content ──────────────────────────────────────────────────────────────────

const CONTENT_FIELDS =
  'c.id, c.Title, c.title, c.contentStatus, c.Live, c.scheduledPublishDate, c.publishedAt, c.type, c.publishTarget, c["Cloud Provider"], c.cloudProvider, c.publishError, c.scheduledPublishError';

/**
 * Where a content item opens from the calendar: its page on the Review Queue.
 */
const contentHref = (row) => `/admin/review-queue/${encodeURIComponent(row.id)}?source=content`;
const contentMeta = (row) => ({
  provider: row['Cloud Provider'] || row.cloudProvider || null,
  publishTarget: row.publishTarget || row.type || null,
});

/** What the item says went wrong, when something did. */
function scheduleError(error, overdue) {
  if (error) return text(error, 300);
  return overdue ? 'The scheduled time passed and the content is not live.' : null;
}

function scheduledContentItem(row, when) {
  const error = row.publishError || row.scheduledPublishError || null;
  // A schedule still in the past with the content not live: the publisher
  // ran (or should have) and the item did not go out.
  const overdue = Date.parse(when.iso) < Date.now() - 20 * 60 * 1000;
  return item({
    id: `content:${row.id}`,
    kind: 'content',
    title: row.Title || row.title,
    start: when.iso,
    allDay: when.allDay,
    status: error || overdue ? 'failed' : 'scheduled',
    href: contentHref(row),
    sourceId: row.id,
    sourceCollection: 'content',
    meta: {
      contentStatus: String(row.contentStatus || ''),
      ...contentMeta(row),
      error: scheduleError(error, overdue),
    },
  });
}

function publishedContentItem(row, when) {
  return item({
    id: `content:${row.id}:published`,
    kind: 'content',
    title: row.Title || row.title,
    start: when.iso,
    allDay: when.allDay,
    status: 'published',
    href: contentHref(row),
    sourceId: row.id,
    sourceCollection: 'content',
    meta: { contentStatus: String(row.contentStatus || 'published'), ...contentMeta(row) },
  });
}

const isDropped = (row) => ['rejected', 'archived'].includes(String(row.contentStatus || ''));

// Not live as the code reads it (`Live === true`): anything but the boolean
// true. `c.Live != true` would drop a null Live, since Cosmos compares a null
// with a value as undefined.
const NOT_LIVE = '(NOT IS_BOOL(c.Live) OR c.Live = false)';

/** Content due to publish in the window, plus what went live in it. */
export async function collectContentSchedules({ store, from, to }) {
  const params = windowParams(from, to);
  const [scheduled, published] = await Promise.all([
    store.queryDocs(
      'content',
      `SELECT TOP ${PER_SOURCE_LIMIT} ${CONTENT_FIELDS} FROM c WHERE IS_STRING(c.scheduledPublishDate) AND c.scheduledPublishDate >= @from AND c.scheduledPublishDate < @to AND ${NOT_LIVE}`,
      params
    ),
    store.queryDocs(
      'content',
      `SELECT TOP ${PER_SOURCE_LIMIT} ${CONTENT_FIELDS} FROM c WHERE c.Live = true AND IS_STRING(c.publishedAt) AND c.publishedAt >= @from AND c.publishedAt < @to`,
      params
    ),
  ]);
  const window = { from, to };
  const pending = rowsInWindow(scheduled, window, (row) => row.scheduledPublishDate)
    .filter(({ row }) => !isDropped(row))
    .map(({ row, when }) => scheduledContentItem(row, when));
  const live = rowsInWindow(published, window, (row) => row.publishedAt).map(({ row, when }) =>
    publishedContentItem(row, when)
  );
  return [...pending, ...live];
}

// ── newsletter ───────────────────────────────────────────────────────────────

/** Newsletter issues by when they send (scheduled) or sent. */
export async function collectNewsletterIssues({ store, from, to }) {
  const rows = await store.queryDocs(
    'newsletters',
    `SELECT TOP ${PER_SOURCE_LIMIT} c.id, c.status, c.subject, c.scheduledAt, c.sentAt, c.lastError, c.broadcastId FROM c WHERE c.kind = 'weekly_issue' AND c.status != 'deleted' AND ((IS_STRING(c.sentAt) AND c.sentAt >= @from AND c.sentAt < @to) OR (IS_STRING(c.scheduledAt) AND c.scheduledAt >= @from AND c.scheduledAt < @to))`,
    windowParams(from, to)
  );
  const kept = (rows || []).filter((row) => !['draft', 'rejected'].includes(row.status));
  const sendsAt = (row) => (row.status === 'sent' ? row.sentAt : row.scheduledAt || row.sentAt);
  return rowsInWindow(kept, { from, to }, sendsAt).map(({ row, when }) =>
    item({
      id: `newsletter:${row.id}`,
      kind: 'newsletter',
      title: row.subject || row.id,
      start: when.iso,
      status: row.status,
      href: `/admin/newsletter-hub?tab=published&issue=${encodeURIComponent(row.id)}`,
      sourceId: row.id,
      sourceCollection: 'newsletters',
      meta: {
        error: row.lastError ? text(row.lastError, 300) : null,
        broadcastId: row.broadcastId || null,
      },
    })
  );
}

// ── social ───────────────────────────────────────────────────────────────────

/** Social posts by scheduled time, every status, the status carried. */
export async function collectSocialPosts({ store, from, to }) {
  const rows = await store.queryDocs(
    'social_posts',
    `SELECT TOP ${PER_SOURCE_LIMIT} c.id, c.caption, c.status, c.scheduledAt, c.platforms, c.accountIds, c.contentId, c.url, c.syncStatus, c.syncError, c.publerPostIds FROM c WHERE IS_STRING(c.scheduledAt) AND c.scheduledAt >= @from AND c.scheduledAt < @to`,
    windowParams(from, to)
  );
  return rowsInWindow(rows, { from, to }, (row) => row.scheduledAt).map(({ row, when }) => {
    const failed = row.status === 'failed' || row.syncStatus === 'failed';
    return item({
      id: `social:${row.id}`,
      kind: 'social',
      title: row.caption || 'Social post',
      start: when.iso,
      status: failed ? 'failed' : row.status || 'scheduled',
      href: '/admin/social-hub?tab=queue',
      sourceId: row.id,
      sourceCollection: 'social_posts',
      meta: {
        platforms: Array.isArray(row.platforms) ? row.platforms : [],
        accountIds: Array.isArray(row.accountIds) ? row.accountIds : [],
        contentId: row.contentId || null,
        url: row.url || null,
        caption: text(row.caption, 2000),
        error: row.syncError ? text(row.syncError, 300) : null,
        publerPostIds: Array.isArray(row.publerPostIds) ? row.publerPostIds : [],
      },
    });
  });
}

// ── speaking ─────────────────────────────────────────────────────────────────

/**
 * A talk's status as the Calendar shows it (#2162): an accepted talk is
 * APPROVED, an idea or a proposal still waiting is PENDING, and declined or
 * delivered keep their own word. The stored status rides along in `meta`, so
 * the hub stays the one place it is changed and the Calendar only reads it.
 */
export const SPEAKING_STATUS_LABELS = Object.freeze({
  accepted: { status: 'approved', label: 'APPROVED' },
  idea: { status: 'pending', label: 'PENDING' },
  proposed: { status: 'pending', label: 'PENDING' },
  declined: { status: 'declined', label: 'DECLINED' },
  // The Calendar's `declined` already means "not going ahead", for a talk and for an event.
  not_going: { status: 'declined', label: 'NOT GOING' },
  delivered: { status: 'delivered', label: 'DELIVERED' },
});

/** A talk with no status yet is a plan, so it is PENDING too. */
function speakingStatus(row) {
  return SPEAKING_STATUS_LABELS[row.status] || SPEAKING_STATUS_LABELS.idea;
}

/** The talk's own entry on the Speaking page (`?talk=`, read by useLinkedTalk). */
export const speakingHref = (id) => `/admin/speaking?talk=${encodeURIComponent(id)}`;

/** The last day of a talk that runs over several, when the record has one after its first. */
function endOf(row, when) {
  const end = toInstant(row.endDate);
  return end && Date.parse(end.iso) > Date.parse(when.iso) ? end.iso : null;
}

/**
 * The hours of a talk that has a start, as instants. A talk over several days
 * keeps its days: one pair of hours cannot say when on each of them.
 */
const hoursOf = (row, when) =>
  when.allDay
    ? timedSpan({
        day: when.iso.slice(0, 10),
        startTime: row.startTime,
        endTime: row.endTime,
        timeZone: row.timeZone,
      })
    : null;

/** What the talk is called, from its first session, else its topic. */
function sessionTitle(row) {
  const first = Array.isArray(row.sessions) ? row.sessions.find((session) => session?.title) : null;
  return text(first?.title || row.topic) || null;
}

/**
 * One speaking date as a calendar item: the talk itself (kind `speaking`) or
 * its call-for-papers deadline (kind `cfp-deadline`, all day). Both open the
 * talk on the Speaking page and point at the one `speakerevents` record, so a
 * change made in the hub shows here at the next read and nothing is copied.
 */
function speakingItem(row, when, field) {
  const title = row.eventName || row.name || 'Speaking event';
  const { status, label } = speakingStatus(row);
  const common = {
    start: when.iso,
    allDay: when.allDay,
    href: speakingHref(row.id),
    sourceId: row.id,
    sourceCollection: 'speakerevents',
  };
  if (field === 'cfpDeadline') {
    return item({
      ...common,
      id: `speaking:${row.id}:cfp`,
      kind: 'cfp-deadline',
      title: `CFP deadline: ${title}`,
      allDay: true,
      status: 'deadline',
      meta: { deadline: 'cfp', talkStatus: row.status || null, label },
    });
  }
  const end = endOf(row, when);
  const hours = end ? null : hoursOf(row, when);
  return item({
    ...common,
    id: `speaking:${row.id}`,
    kind: 'speaking',
    title,
    start: hours ? hours.start : when.iso,
    end: hours ? hours.end : end,
    allDay: !hours && when.allDay,
    status,
    meta: {
      label,
      talkStatus: row.status || null,
      location: row.location || null,
      topic: sessionTitle(row),
      timeZone: hours ? row.timeZone || null : null,
      hidden: row.display === false,
      imported: Boolean(row.icsUid),
    },
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * True when a talk is on at least one day of the window: it starts inside it,
 * or it started earlier and its last day (the whole of that day) reaches into
 * it. So a three-day conference that began last week still shows this week.
 */
function talkInWindow(row, when, { from, to }) {
  if (inWindow(when, from, to)) return true;
  const end = endOf(row, when);
  return Boolean(end) && Date.parse(when.iso) < to.getTime() && Date.parse(end) + DAY_MS > from.getTime();
}

/** The talk itself when it overlaps the window, and its CFP deadline when that falls inside it. */
function speakingItemsOf(row, window) {
  const out = [];
  const when = toInstant(row.date);
  if (when && talkInWindow(row, when, window)) out.push(speakingItem(row, when, 'date'));
  const cfp = toInstant(row.cfpDeadline);
  if (cfp && inWindow(cfp, window.from, window.to)) out.push(speakingItem(row, cfp, 'cfpDeadline'));
  return out;
}

/**
 * Speaking events whose days overlap the window (a talk over several days
 * that began before it included), and their CFP deadlines when recorded.
 */
export async function collectSpeakingEvents({ store, from, to }) {
  const rows = await store.queryDocs(
    'speakerevents',
    `SELECT TOP ${PER_SOURCE_LIMIT} c.id, c.eventName, c.name, c.date, c.endDate, c.startTime, c.endTime, c.timeZone, c.cfpDeadline, c.status, c.location, c.topic, c.sessions, c.display, c.icsUid FROM c WHERE (IS_STRING(c.date) AND c.date < @toDay AND (c.date >= @fromDay OR (IS_STRING(c.endDate) AND c.endDate >= @fromDay))) OR (IS_STRING(c.cfpDeadline) AND c.cfpDeadline >= @fromDay AND c.cfpDeadline < @toDay)`,
    dayParams(from, to)
  );
  return (rows || []).flatMap((row) => speakingItemsOf(row, { from, to }));
}

// ── certifications ───────────────────────────────────────────────────────────

/** The two certification dates: the id suffix, the title verb and the deadline name. */
const CERT_DEADLINES = {
  expDate: { suffix: 'expires', verb: 'Expires', deadline: 'expiration' },
  renewalDate: { suffix: 'renewal', verb: 'Renew', deadline: 'renewal' },
};

function certificationItem(row, when, field) {
  const { suffix, verb, deadline } = CERT_DEADLINES[field];
  return item({
    id: `certification:${row.id}:${suffix}`,
    kind: 'certification',
    title: `${verb}: ${row.name || 'Certification'}`,
    start: when.iso,
    allDay: when.allDay,
    status: 'deadline',
    // The certification itself, with its editor open over the Renewals tab (the
    // page reads `certification`); it used to open the Renewals list only.
    href: `/admin/certifications?tab=dates&certification=${encodeURIComponent(row.id)}`,
    sourceId: row.id,
    sourceCollection: 'certifications',
    meta: { issuer: row.issuer || null, deadline },
  });
}

/**
 * A certification's dates are days (ADR 0033), whatever hour an import left on
 * them: read with one, midnight UTC is the evening before in the Americas.
 */
const certificationDays = (row) => ({
  ...row,
  ...Object.fromEntries(Object.keys(CERT_DEADLINES).map((field) => [field, toCalendarDate(row[field])])),
});

/** Certification expirations and renewal dates. */
export async function collectCertifications({ store, from, to }) {
  const rows = await store.queryDocs(
    'certifications',
    `SELECT TOP ${PER_SOURCE_LIMIT} c.id, c.name, c.issuer, c.expDate, c.renewalDate FROM c WHERE (IS_STRING(c.expDate) AND c.expDate >= @fromDay AND c.expDate < @toDay) OR (IS_STRING(c.renewalDate) AND c.renewalDate >= @fromDay AND c.renewalDate < @toDay)`,
    dayParams(from, to)
  );
  return itemsPerDate((rows || []).map(certificationDays), { from, to }, Object.keys(CERT_DEADLINES), certificationItem);
}

// ── ambassador ───────────────────────────────────────────────────────────────

/** A thrown Cosmos error that means the container is not there. */
export const isContainerMissing = (error) =>
  error?.code === 404 ||
  error?.statusCode === 404 ||
  /NotFound|Resource Not Found|does not exist/i.test(String(error?.message ?? ''));

const AMBASSADOR_DEADLINES = {
  submissionDeadline: 'Submit',
  renewalDate: 'Renew',
  expirationDate: 'Expires',
};

function ambassadorItem(row, when, field) {
  // The program's name as it is today, as the Dashboard and the reminders say
  // it (ambassador/attention.js). An application's own title is the name its
  // program had when it started, unless the owner changed it; it is used
  // when the program could not be read.
  const name = row.programName || row.title || row.programId || 'Ambassador application';
  return item({
    id: `ambassador:${row.id}:${field}`,
    kind: 'ambassador',
    title: `${AMBASSADOR_DEADLINES[field]}: ${name}`,
    start: when.iso,
    allDay: when.allDay,
    status: 'deadline',
    // The application itself, not the hub's Dashboard (#1886).
    href: ambassadorHref(row.id),
    sourceId: row.id,
    sourceCollection: 'ambassador',
    meta: { deadline: field, applicationStatus: row.status || null },
  });
}

/**
 * The dates of one application that belong on the calendar, by the rules the
 * Dashboard and the reminders use (ambassador/attention.js): a submission
 * deadline while the application is open, and a membership's renewal and
 * end dates from the cycle that was accepted, which stays the membership's
 * dates (`standing`) while a new application is prepared in the same record.
 * A refusal's end date is the day the window reopens, not an expiry, and is
 * left out. A record from before the states were worked out (no
 * `stateModel`) keeps every date it has, as it always did.
 *
 * The submission deadline is the one that applies today: the program's
 * closing date until the owner types their own (ambassador/deadline.js).
 * `program` is the application's program, or null when it could not be read;
 * the application's stored date is then used as it is. `today` is a day; a
 * closing date before it is not taken up by an application that never held it.
 */
export function ambassadorCalendarDates(row, program = null, today = null) {
  const named = program?.name ? { ...row, programName: program.name } : row;
  // Nothing is submitted or renewed where the membership is held from the first day.
  if (isMemberFromStart(program)) {
    return { ...named, submissionDeadline: null, renewalDate: null, expirationDate: null };
  }
  const deadline = effectiveDeadline(row, program, today);
  if (row.stateModel !== 2) return { ...named, submissionDeadline: deadline };
  return datesByState({ ...named, submissionDeadline: deadline });
}

function datesByState(row) {
  const decided = row.status === 'accepted' || row.status === 'denied';
  const open = !decided && row.status !== 'submitted';
  const standing = !decided && row.standing?.state === 'accepted' ? row.standing : null;
  const held = row.status === 'accepted' ? row : standing;
  return {
    ...row,
    submissionDeadline: open ? row.submissionDeadline : null,
    renewalDate: held?.renewalDate ?? null,
    expirationDate: held?.expirationDate ?? null,
  };
}

const dayWithin = (field) => `(IS_STRING(${field}) AND ${field} >= @fromDay AND ${field} < @toDay)`;
const AMBASSADOR_DAYS = [
  'c.submissionDeadline',
  'c.renewalDate',
  'c.expirationDate',
  'c.standing.renewalDate',
  'c.standing.expirationDate',
]
  .map(dayWithin)
  .join(' OR ');

const AMBASSADOR_LIVE = '(NOT IS_DEFINED(c.softDeletedAt) OR IS_NULL(c.softDeletedAt))';

/**
 * Ambassador application deadlines; nothing until the container is provisioned.
 *
 * Two reads. The programs come first (tens of rows), because an application
 * follows its program's closing date until the owner types their own: an
 * application whose stored date is empty or out of date belongs on the
 * calendar when its program closes inside the window, so the applications of
 * those programs are read too, whatever date they store.
 */
export async function collectAmbassadorDeadlines({ store, from, to, now = () => new Date() }) {
  let programs;
  let rows;
  try {
    programs = await store.queryDocs(
      'ambassador',
      `SELECT TOP ${PER_SOURCE_LIMIT} c.id, c.name, c.membershipStatus, c.joining, c.applicationWindow FROM c WHERE c.docType = 'program' AND ${AMBASSADOR_LIVE}`,
      []
    );
    const params = dayParams(from, to);
    const [fromDay, toDay] = params.map(({ value }) => value);
    const closing = (programs || [])
      .filter((program) => {
        const day = closingDate(program);
        return day && day >= fromDay && day < toDay;
      })
      .map((program) => program.id);
    rows = await store.queryDocs(
      'ambassador',
      `SELECT TOP ${PER_SOURCE_LIMIT} c.id, c.programId, c.title, c.status, c.stateModel, c.standing, c.submissionDeadline, c.deadlineFromProgram, c.renewalDate, c.expirationDate FROM c WHERE c.docType = 'application' AND ${AMBASSADOR_LIVE} AND (${AMBASSADOR_DAYS} OR ARRAY_CONTAINS(@closing, c.programId))`,
      [...params, { name: '@closing', value: closing }]
    );
  } catch (error) {
    if (isContainerMissing(error)) return [];
    throw error;
  }
  const byId = new Map((programs || []).map((program) => [program.id, program]));
  const today = now().toISOString().slice(0, 10);
  return itemsPerDate(
    (rows || []).map((row) => ambassadorCalendarDates(row, byId.get(row.programId) || null, today)),
    { from, to },
    Object.keys(AMBASSADOR_DEADLINES),
    ambassadorItem
  );
}

// ── audio ────────────────────────────────────────────────────────────────────

/** Listen & Learn episodes by the day they were approved for the site. */
export async function collectListenAndLearnReleases({ store, from, to }) {
  const rows = await store.queryDocs(
    'listen_and_learn_episodes',
    `SELECT TOP ${PER_SOURCE_LIMIT} c.id, c.title, c.provider, c.setId, c.status, c.approvedAt FROM c WHERE IS_STRING(c.approvedAt) AND c.approvedAt >= @from AND c.approvedAt < @to`,
    windowParams(from, to)
  );
  return rowsInWindow(rows, { from, to }, (row) => row.approvedAt).map(({ row, when }) =>
    item({
      id: `audio:${row.id}`,
      kind: 'audio',
      title: row.title || 'Listen & Learn episode',
      start: when.iso,
      status: row.status === 'published' ? 'published' : row.status || 'draft',
      href: '/admin/listen-and-learn',
      sourceId: row.id,
      sourceCollection: 'listen_and_learn_episodes',
      meta: { provider: row.provider || null, setId: row.setId || null },
    })
  );
}

/** Every source, by name. The read runs all of them; a failure names its key. */
export const COLLECTORS = Object.freeze({
  content: collectContentSchedules,
  newsletter: collectNewsletterIssues,
  social: collectSocialPosts,
  // Talks (kind speaking) and their CFP deadlines (kind cfp-deadline): one
  // source, so `?kinds=speaking` brings both.
  speaking: collectSpeakingEvents,
  // Community events the owner marked on Events to apply to: kind opportunity
  // for one applied to or accepted, kind cfp-deadline for a call that closes.
  opportunity: collectOpportunities,
  certification: collectCertifications,
  // Certifications the providers are retiring, a week before the last day
  // (lib/cert-retirements). Not the owner's own running out: that is above.
  'cert-retirement': collectCertRetirements,
  // The owner's exam dates (kind exam) and vouchers' last days (kind voucher).
  // Owner only, like attend below.
  exam: collectCertPlans,
  // The Cert tracker's dates (lib/cert-tracker, #2436), as the same two kinds,
  // without the ones the source above already shows. Owner only too.
  'cert-tracker': collectTrackerDates,
  ambassador: collectAmbassadorDeadlines,
  audio: collectListenAndLearnReleases,
  // The owner's own dated alerts (lib/calendar-alerts); read-only, like every source.
  alert: collectAlerts,
  // Subscription renewals from the Cost page's ledger (lib/cost); read-only too.
  renewal: collectRenewals,
  // Events the owner means to attend (lib/attend-events, #2228): kind attend
  // for the event and its trip items, kind attend-deadline for its dates.
  // Owner only: lib/calendar.js runs it only for OWNER_ONLY_SOURCES' role.
  attend: collectAttendEvents,
  // What visitors booked with the owner in Microsoft Bookings, read from
  // Microsoft each time and never kept (lib/work-bookings). Owner only.
  booking: collectBookings,
});
