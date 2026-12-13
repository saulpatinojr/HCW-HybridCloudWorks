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
 *     as it was, rather than approved and then refused.
 */
import { buildContentQualityReport, buildImageReadinessReport } from '../cms/content-quality.js';
import { normalizeCurrentStatusForBlogOnly } from '../cms/content-update-validation.js';
import { normalizePublishTarget } from '../cms/publish-targets.js';
import { collectContentSchedules } from '../calendar/collectors.js';
import { saveContentSchedule, unscheduleContent } from '../content-workflow/schedule.js';

/** The statuses an agent may schedule or publish from. */
export const AGENT_PUBLISHABLE_STATUSES = Object.freeze(['in_review', 'approved', 'forge_ready']);

/** The calendar window an agent reads: a week back, and this many days ahead by default. */
export const CALENDAR_DAYS_DEFAULT = 60;
export const CALENDAR_DAYS_MAX = 180;
const CALENDAR_DAYS_BACK = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** How many posts waiting for a date the calendar lists. */
export const WAITING_LIMIT = 50;

const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const statusOf = (doc) => normalizeCurrentStatusForBlogOnly(doc.contentStatus || 'ingested');
const targetOf = (doc) => normalizePublishTarget(doc.publishTarget, doc.type || doc.contentType);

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

/** Why an agent may not schedule or publish this document, as the response, or null. */
export function publishRefusal(id, doc) {
  if (!doc) return json(404, { error: `content ${id} not found` });
  if (doc.Live === true) {
    return json(409, { error: 'This post is live. An agent key cannot change or republish a live page.' });
  }
  if (targetOf(doc) !== 'blog') {
    return json(409, { error: 'Only blog posts can be scheduled or published with an agent key.' });
  }
  const status = statusOf(doc);
  if (!AGENT_PUBLISHABLE_STATUSES.includes(status)) {
    const hint = status === 'drafting' ? ' Send it to review first.' : '';
    return json(409, {
      error: `Cannot schedule or publish from status '${status}'. Allowed: ${AGENT_PUBLISHABLE_STATUSES.join(', ')}.${hint}`,
    });
  }
  return null;
}

/** The 409 for a post the gates would refuse, with what to fix. Nothing was written. */
const notReady = (readiness) =>
  json(409, {
    error: 'Not ready to publish. Fix the issues in contentQuality and imageReadiness first.',
    ...readiness,
  });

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

/** Posts that could go on the calendar but have no date yet. */
async function waitingPosts(store) {
  const rows = await store.queryDocs(
    'content',
    `SELECT TOP ${WAITING_LIMIT} c.id, c.Title, c.title, c.contentStatus, c.updatedAt, c.type, c.publishTarget FROM c WHERE ARRAY_CONTAINS(@statuses, c.contentStatus) AND (NOT IS_DEFINED(c.Live) OR c.Live != true) AND NOT IS_STRING(c.scheduledPublishDate)`,
    [{ name: '@statuses', value: [...AGENT_PUBLISHABLE_STATUSES] }],
  );
  return (rows || []).map((row) => ({
    id: row.id,
    title: row.Title || row.title || '',
    contentStatus: String(row.contentStatus || ''),
    updatedAt: row.updatedAt || null,
  }));
}

/**
 * @param {object} deps
 * @param {{ queryDocs: Function, readDoc: Function, patchDoc: Function }} deps.store
 * @param {(contentId: string, params: object) => Promise<object>} deps.processPublish
 *   the pipeline's processPublishContent (publish.js createPublishHandlers)
 * @param {() => Date} deps.now
 */
export function createAgentPublishing({ store, processPublish, now }) {
  const asPublisher = (auth) => ({
    requireRole: async () => ({ user: auth.user, role: 'publisher', error: null }),
  });

  /** The document, and the refusal or the readiness, for one id. */
  async function checked(id) {
    const doc = id ? await store.readDoc('content', id, id) : null;
    const refusal = publishRefusal(id, doc);
    if (refusal) return { refusal };
    const readiness = readinessOf(doc);
    return readiness.ready ? { doc, readiness } : { refusal: notReady(readiness) };
  }

  return {
    /** GET content/{id}/readiness — the gate reports, nothing written. */
    async readiness(request) {
      const id = idOf(request);
      const doc = id ? await store.readDoc('content', id, id) : null;
      if (!doc) return json(404, { error: `content ${id} not found` });
      return json(200, { contentId: id, contentStatus: statusOf(doc), Live: doc.Live === true, ...readinessOf(doc) });
    },

    /** GET calendar?days= — what is scheduled, what went live, and what waits for a date. */
    async calendar(request) {
      const days = calendarDays(request?.query);
      const start = now().getTime();
      const from = new Date(start - CALENDAR_DAYS_BACK * DAY_MS);
      const to = new Date(start + days * DAY_MS);
      const [items, waiting] = await Promise.all([
        collectContentSchedules({ store, from, to }),
        waitingPosts(store),
      ]);
      return json(200, {
        from: from.toISOString(),
        to: to.toISOString(),
        items,
        waitingForADate: waiting,
        timeZone: 'UTC',
      });
    },

    /** POST content/{id}/schedule { scheduledPublishDate } — approve it and set the date. */
    async schedule(request, context, auth) {
      const id = idOf(request);
      const { scheduledPublishDate = null } = await readBody(request);
      const { refusal } = await checked(id);
      if (refusal) return refusal;
      return saveContentSchedule(
        { guard: asPublisher(auth), store, now },
        bodyRequest(request, { contentId: id, instantPublish: false, scheduledPublishDate }),
        context,
      );
    },

    /** POST content/{id}/unschedule — clear the date of a blog post; the status stays. */
    async unschedule(request, context, auth) {
      const id = idOf(request);
      const doc = id ? await store.readDoc('content', id, id) : null;
      if (doc && targetOf(doc) !== 'blog') {
        return json(409, { error: 'Only blog posts can be scheduled or published with an agent key.' });
      }
      return unscheduleContent(
        { guard: asPublisher(auth), store, now },
        bodyRequest(request, { contentId: idOf(request) }),
        context,
      );
    },

    /** POST content/{id}/publish — approve it and publish it now, through every gate. */
    async publish(request, context, auth) {
      const id = idOf(request);
      const { refusal } = await checked(id);
      if (refusal) return refusal;
      const approved = await saveContentSchedule(
        { guard: asPublisher(auth), store, now },
        bodyRequest(request, { contentId: id, instantPublish: true }),
        context,
      );
      if (approved.status !== 200) return approved;
      const result = await processPublish(id, {
        user: auth.user,
        markLive: true,
        createSlugPageTrigger: true,
        addToCurated: true,
      });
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
      approved: true,
      ...(result.contentQuality ? { contentQuality: result.contentQuality } : {}),
      ...(result.imageReadiness ? { imageReadiness: result.imageReadiness } : {}),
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
