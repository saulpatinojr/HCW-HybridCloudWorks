/**
 * agent-content/publishing.js — what an agent key may do with the content
 * calendar and publishing (ADR 0050), behind the `calendar.schedule` and
 * `posts.publish` switches.
 *
 * Nothing is reimplemented. Scheduling and unscheduling are the schedule
 * routes a person calls (content-workflow/schedule.js), the scheduled post is
 * published by the same fifteen-minute timer (scheduled-publish.js), and an
 * immediate publish is processPublishContent, the pipeline the publish route,
 * the timer and the Telegram worker share, called the way the timer calls it:
 * no bypass flag, so the status, quality, image, slug and metadata gates all
 * run. The agent's identity rides in the role guard's place, so updatedBy and
 * the version history say `claude (agent)`.
 *
 * What this adds is narrower, never wider:
 *   - only a blog post (an interview has consent rules a key must not reach);
 *   - only from In Review, Approved or Forge ready, so a draft still goes
 *     through review first, and never a live page (nothing here unpublishes
 *     or changes what is live);
 *   - the quality and image gates are read BEFORE anything is written, so a
 *     post that would fail is refused with the reports and its status is left
 *     as it was, rather than approved and then refused;
 *   - the approve-and-date write is pinned to the document those checks read
 *     (its `_etag`), so a post someone changed in between, sent back to
 *     Drafts for instance, is refused with a conflict and never approved;
 *   - the pipeline's own read of the post is checked again, so a post that
 *     went live, was deleted or stopped being a blog post between the
 *     approval and the publish is refused (the pipeline's write is already
 *     pinned to the document it read);
 *   - the readiness answer and the calendar's waiting list cover only the
 *     posts an agent may act on, and no answer here carries the image URL or
 *     prompt names (issues and scores only);
 *   - "a blog post" is the pipeline's own test: an interview by type or by
 *     target is never one, whatever its other field says.
 */
import { buildContentQualityReport, buildImageReadinessReport } from '../cms/content-quality.js';
import { normalizeCurrentStatusForBlogOnly } from '../cms/content-update-validation.js';
import { normalizePublishTarget } from '../cms/publish-targets.js';
import { collectContentSchedules } from '../calendar/collectors.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { AuthoredError } from '../http/error-response.js';
import { isInterviewTarget } from '../interviews/publish-gate.js';
import { isPublicDocument, isSoftDeleted } from '../public-read-rules.js';
import { saveContentSchedule, unscheduleContent } from '../content-workflow/schedule.js';

/** The statuses an agent may schedule or publish from. */
export const AGENT_PUBLISHABLE_STATUSES = Object.freeze(['in_review', 'approved', 'forge_ready']);

/** The statuses an agent may check readiness for: those, and a draft before review. */
export const AGENT_READINESS_STATUSES = Object.freeze(['drafting', ...AGENT_PUBLISHABLE_STATUSES]);

/** The calendar window an agent reads: a week back, and this many days ahead by default. */
export const CALENDAR_DAYS_DEFAULT = 60;
export const CALENDAR_DAYS_MAX = 180;
const CALENDAR_DAYS_BACK = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** How many posts waiting for a date the calendar lists. */
export const WAITING_LIMIT = 50;

/**
 * How many rows the waiting list reads to find them. Some rows the query
 * returns are still refused by the code's own tests (a target that is not
 * blog), so it reads more than it lists, newest change first.
 */
export const WAITING_SCAN = 500;

// Every answer here is for one key's caller, so none is kept by a browser or a proxy.
const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
});

const statusOf = (doc) => normalizeCurrentStatusForBlogOnly(doc.contentStatus || 'ingested');
const targetOf = (doc) => normalizePublishTarget(doc.publishTarget, doc.type || doc.contentType);

/**
 * A blog post by every field the pipeline reads: its resolved target is blog,
 * and neither its type nor its target is an interview (the pipeline's own
 * test, publish-pipeline.js publishGates), so an interview whose target says
 * blog is still an interview.
 */
const isAgentBlogPost = (doc) =>
  targetOf(doc) === 'blog' && !isInterviewTarget(doc.type) && !isInterviewTarget(doc.publishTarget);

/**
 * The gate reports, as the pipeline would build them for this document.
 * Read-only: the pipeline writes a failed report onto the document, this does not.
 */
export function readinessOf(doc) {
  const target = targetOf(doc);
  const contentQuality = buildContentQualityReport(doc, doc.contentQuality?.critique, target);
  const imageReadiness = buildImageReadinessReport(doc, target);
  return {
    ready: contentQuality.ready && imageReadiness.ready,
    publishTarget: target,
    contentQuality,
    imageReadiness,
  };
}

/**
 * The readiness an agent key is shown: the scores, the verdicts and the
 * issues to fix, without the image URLs and prompt names the image report
 * also carries (those stay behind the Editor).
 */
export function readinessView(readiness) {
  return { ...readiness, imageReadiness: imageView(readiness.imageReadiness) };
}

/** The image report without its URL and prompt names, saying only whether they are set. */
export function imageView(report) {
  const { heroImageUrl, promptSet, promptName, ...image } = report || {};
  return { ...image, hasHeroImage: Boolean(heroImageUrl), hasPromptName: Boolean(promptSet && promptName) };
}

/**
 * Why an agent may not touch this document's calendar entry at all: missing
 * or deleted, public by any of the site's own tests (`Live`, the older
 * `Status: 'Live'`, a published status: public-read-rules.js
 * isPublicDocument), or not a blog post.
 */
function calendarRefusal(id, doc) {
  if (!doc || isSoftDeleted(doc)) return json(404, { error: `content ${id} not found` });
  if (doc.Live === true || isPublicDocument(doc)) {
    return json(409, { error: 'This post is live. An agent key cannot change or republish a live page.' });
  }
  if (!isAgentBlogPost(doc)) {
    return json(409, { error: 'Only blog posts can be scheduled or published with an agent key.' });
  }
  return null;
}

/** Why an agent may not schedule or publish this document, as the response, or null. */
export function publishRefusal(id, doc) {
  const refusal = calendarRefusal(id, doc);
  if (refusal) return refusal;
  const status = statusOf(doc);
  if (!AGENT_PUBLISHABLE_STATUSES.includes(status)) {
    const hint = status === 'drafting' ? ' Send it to review first.' : '';
    return json(409, {
      error: `Cannot schedule or publish from status '${status}'. Allowed: ${AGENT_PUBLISHABLE_STATUSES.join(', ')}.${hint}`,
    });
  }
  return null;
}

/** Why an agent may not read this document's readiness, as the response, or null. */
export function readinessRefusal(id, doc) {
  const refusal = calendarRefusal(id, doc);
  if (refusal) return refusal;
  const status = statusOf(doc);
  if (!AGENT_READINESS_STATUSES.includes(status)) {
    return json(409, {
      error: `Readiness is for posts on their way to publishing. Allowed: ${AGENT_READINESS_STATUSES.join(', ')}.`,
    });
  }
  return null;
}

/** The 409 for a post the gates would refuse, with what to fix. Nothing was written. */
const notReady = (readiness) =>
  json(409, {
    error: 'Not ready to publish. Fix the issues in contentQuality and imageReadiness first.',
    ...readinessView(readiness),
  });

/** The 409 for a post that changed after the checks read it. Nothing was written. */
const changedSinceCheck = (id) =>
  json(409, { error: 'The post changed after the checks read it. Read it again and retry.', contentId: id });

/**
 * The store the schedule route writes through: it reads the document the
 * checks read, and every write carries that document's `_etag`, so a lost
 * race is a 412 the caller turns into a conflict instead of an approval.
 */
function pinnedTo(store, doc) {
  // `approvedEtag` is the version the approval wrote, so the publish can
  // refuse a post someone edited after it was approved.
  const race = { lost: false, approvedEtag: null };
  return {
    race,
    store: {
      ...store,
      readDoc: async () => doc,
      async patchDoc(container, id, updates, options = {}) {
        try {
          const written = await store.patchDoc(container, id, updates, { ...options, ifMatch: doc._etag });
          if (container === 'content' && typeof written?._etag === 'string') race.approvedEtag = written._etag;
          return written;
        } catch (error) {
          if (isPreconditionFailed(error)) race.lost = true;
          throw error;
        }
      },
    },
  };
}

/** The sentence for a post that went live between the approval and the publish. */
export const WENT_LIVE = 'This post went live while it was being published. An agent key cannot republish a live page.';

/** The sentence for a post that stopped being a blog post between the approval and the publish. */
export const NO_LONGER_BLOG =
  'This post changed while it was being published and is no longer a blog post an agent key may publish. Read it again.';

/** The sentence for a post someone edited between the approval and the publish. */
export const EDITED_AFTER_APPROVAL =
  'This post was edited after it was approved, so it was not published. It stays approved; read it again and publish the version you checked.';

/** Why the pipeline's read of the post must stop, as an authored error, or null. */
function changedForThePipeline(doc) {
  if (doc.Live === true || isPublicDocument(doc)) return new AuthoredError(WENT_LIVE, { code: 'WENT_LIVE', status: 409 });
  if (isSoftDeleted(doc) || !isAgentBlogPost(doc)) {
    return new AuthoredError(NO_LONGER_BLOG, { code: 'NO_LONGER_BLOG', status: 409 });
  }
  return null;
}

/**
 * The pipeline's read of this post, checked again: a post that became
 * public, was deleted or stopped being a blog post after the approval is
 * refused (an authored error the pipeline answers with), so the pipeline
 * never republishes it or publishes it under another target. Other reads
 * pass through.
 */
function recheckedRead(store, contentId, approvedEtag) {
  return async (container, id, partitionKey) => {
    const doc = await store.readDoc(container, id, partitionKey);
    if (container !== 'content' || id !== contentId) return doc;
    // Gone since the approval: refused like a post that stopped being a blog
    // post, not answered as an approved post the pipeline could not find.
    if (!doc) throw new AuthoredError(NO_LONGER_BLOG, { code: 'NO_LONGER_BLOG', status: 409 });
    const stop = changedForThePipeline(doc);
    if (stop) throw stop;
    // Only the exact version the approval wrote may be published.
    if (doc._etag !== approvedEtag) {
      throw new AuthoredError(EDITED_AFTER_APPROVAL, { code: 'EDITED_AFTER_APPROVAL', status: 409 });
    }
    return doc;
  };
}

/** A request the schedule routes read: only `json()` is used. */
const bodyRequest = (original, body) => ({
  headers: original?.headers,
  json: async () => body,
});

const readBody = async (request) => (await request.json().catch(() => null)) || {};

const idOf = (request) => String(request?.params?.id || '');

/** How many days ahead the calendar reads: `?days=`, bounded. */
export function calendarDays(query) {
  const asked = Number.parseInt(String(query?.get?.('days') ?? ''), 10);
  if (!Number.isFinite(asked) || asked < 1) return CALENDAR_DAYS_DEFAULT;
  return Math.min(asked, CALENDAR_DAYS_MAX);
}

/**
 * The waiting-list query. Every test the code makes that SQL can say exactly
 * is here, null-safe (a field stored as null is not set: a restore writes
 * null, and Cosmos compares null with a value as undefined): the statuses,
 * not live by `Live` or the older `Status`, not deleted, not an interview by
 * type or target, no date. `ORDER BY c._ts` is the repository's safe sort,
 * since every document has it.
 */
export const WAITING_QUERY =
  `SELECT TOP ${WAITING_SCAN} c.id, c.Title, c.title, c.contentStatus, c.updatedAt, c.type, c.contentType, c.publishTarget, c.Live, c.Status, c.softDeletedAt, c.softDeleteExpiresAt FROM c` +
  ' WHERE ARRAY_CONTAINS(@statuses, c.contentStatus)' +
  ' AND (NOT IS_BOOL(c.Live) OR c.Live = false)' +
  " AND (NOT IS_STRING(c.Status) OR c.Status != 'Live')" +
  ' AND (NOT IS_DEFINED(c.softDeletedAt) OR IS_NULL(c.softDeletedAt))' +
  ' AND (NOT IS_DEFINED(c.softDeleteExpiresAt) OR IS_NULL(c.softDeleteExpiresAt))' +
  " AND (NOT IS_STRING(c.type) OR LOWER(c.type) != 'interview')" +
  " AND (NOT IS_STRING(c.publishTarget) OR LOWER(c.publishTarget) != 'interview')" +
  ' AND NOT IS_STRING(c.scheduledPublishDate)' +
  ' ORDER BY c._ts DESC';

/**
 * Posts that could go on the calendar but have no date yet: only those an
 * agent may schedule (publishRefusal is null), so the list never offers a
 * post the schedule tool would refuse. The limit is applied after that test,
 * so a refused row never takes the place of one that would be listed.
 */
async function waitingPosts(store) {
  const rows = await store.queryDocs('content', WAITING_QUERY, [
    { name: '@statuses', value: [...AGENT_PUBLISHABLE_STATUSES] },
  ]);
  const eligible = (rows || []).filter((row) => publishRefusal(row.id, row) === null).slice(0, WAITING_LIMIT);
  return eligible.map((row) => ({
    id: row.id,
    title: row.Title || row.title || '',
    contentStatus: String(row.contentStatus || ''),
    updatedAt: row.updatedAt || null,
  }));
}

/** A guard that answers as a publisher, with the agent's own identity. */
const asPublisher = (auth) => ({
  requireRole: async () => ({ user: auth.user, role: 'publisher', error: null }),
});

/** The document, and the refusal or the readiness, for one id. */
async function checkedPost(store, id) {
  const doc = id ? await store.readDoc('content', id, id) : null;
  const refusal = publishRefusal(id, doc);
  if (refusal) return { refusal };
  if (typeof doc._etag !== 'string' || !doc._etag) return { refusal: changedSinceCheck(id) };
  const readiness = readinessOf(doc);
  return readiness.ready ? { doc, readiness } : { refusal: notReady(readiness) };
}

/**
 * Approve and date the post the checks read, through the schedule route, or
 * answer the conflict if it moved in between.
 *
 * @param {{ store: object, now: () => Date }} deps
 * @param {{ request: object, context: object, auth: object, id: string, doc: object, body: object }} call
 */
async function approvePinned({ store, now }, { request, context, auth, id, doc, body }) {
  const pinned = pinnedTo(store, doc);
  const answer = await saveContentSchedule(
    { guard: asPublisher(auth), store: pinned.store, now },
    bodyRequest(request, { contentId: id, ...body }),
    context,
  );
  if (pinned.race.lost) return changedSinceCheck(id);
  return Object.assign(answer, { approvedEtag: pinned.race.approvedEtag });
}

/** GET content/{id}/readiness — the gate reports for a post an agent may act on, nothing written. */
async function readReadiness(store, request) {
  const id = idOf(request);
  const doc = id ? await store.readDoc('content', id, id) : null;
  const refusal = readinessRefusal(id, doc);
  if (refusal) return refusal;
  return json(200, { contentId: id, contentStatus: statusOf(doc), ...readinessView(readinessOf(doc)) });
}

/** GET calendar?days= — what is scheduled, what went live, and what waits for a date. */
async function readCalendarWindow({ store, now }, request) {
  const days = calendarDays(request?.query);
  const start = now().getTime();
  const from = new Date(start - CALENDAR_DAYS_BACK * DAY_MS);
  const to = new Date(start + days * DAY_MS);
  const [items, waiting] = await Promise.all([collectContentSchedules({ store, from, to }), waitingPosts(store)]);
  return json(200, { from: from.toISOString(), to: to.toISOString(), items, waitingForADate: waiting, timeZone: 'UTC' });
}

/**
 * POST content/{id}/unschedule — clear the date of a blog post; the status
 * stays. The write is pinned to the document read here, so a date someone
 * set in between is never erased: that is a conflict.
 */
async function clearDate({ store, now }, request, context, auth) {
  const id = idOf(request);
  const doc = id ? await store.readDoc('content', id, id) : null;
  const refusal = calendarRefusal(id, doc);
  if (refusal) return refusal;
  if (typeof doc._etag !== 'string' || !doc._etag) return changedSinceCheck(id);
  const pinned = pinnedTo(store, doc);
  const answer = await unscheduleContent(
    { guard: asPublisher(auth), store: pinned.store, now },
    bodyRequest(request, { contentId: id }),
    context,
  );
  return pinned.race.lost ? changedSinceCheck(id) : answer;
}

/**
 * @param {object} deps
 * @param {{ queryDocs: Function, readDoc: Function, patchDoc: Function }} deps.store
 * @param {(contentId: string, params: object, reads: { readDoc: Function }) => Promise<object>} deps.processPublish
 *   the pipeline's processPublishContent (publish.js createPublishHandlers),
 *   built over a store whose readDoc is the one given
 * @param {() => Date} deps.now
 */
export function createAgentPublishing({ store, processPublish, now }) {
  const deps = { store, now };
  return {
    readiness: (request) => readReadiness(store, request),
    calendar: (request) => readCalendarWindow(deps, request),
    unschedule: (request, context, auth) => clearDate(deps, request, context, auth),

    /** POST content/{id}/schedule { scheduledPublishDate } — approve it and set the date. */
    async schedule(request, context, auth) {
      const id = idOf(request);
      const { scheduledPublishDate = null } = await readBody(request);
      const { refusal, doc } = await checkedPost(store, id);
      if (refusal) return refusal;
      const body = { instantPublish: false, scheduledPublishDate };
      return approvePinned(deps, { request, context, auth, id, doc, body });
    },

    /** POST content/{id}/publish — approve it and publish it now, through every gate. */
    async publish(request, context, auth) {
      const id = idOf(request);
      const { refusal, doc } = await checkedPost(store, id);
      if (refusal) return refusal;
      const approved = await approvePinned(deps, { request, context, auth, id, doc, body: { instantPublish: true } });
      if (approved.status !== 200) return approved;
      const result = await processPublish(
        id,
        { user: auth.user, markLive: true, createSlugPageTrigger: true, addToCurated: true },
        { readDoc: recheckedRead(store, id, approved.approvedEtag) },
      );
      return publishAnswer(id, result || {});
    },
  };
}

/** The pipeline's result as the agent's answer. */
export function publishAnswer(id, result) {
  if (result.error) {
    return json(409, {
      error: String(result.error),
      contentId: id,
      ...(result.error === WENT_LIVE || result.error === NO_LONGER_BLOG ? {} : { approved: true }),
      ...(result.contentQuality ? { contentQuality: result.contentQuality } : {}),
      ...(result.imageReadiness ? { imageReadiness: imageView(result.imageReadiness) } : {}),
    });
  }
  if (result.skipped) {
    return json(409, { error: result.reason || 'The post changed while publishing; read it again.', contentId: id });
  }
  return json(200, {
    published: true,
    contentId: id,
    slug: result.slug || null,
    publicUrl: result.expectedPublicUrl || null,
    ...(result.warning ? { warning: result.warning } : {}),
  });
}
