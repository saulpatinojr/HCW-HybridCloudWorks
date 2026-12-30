/**
 * agent-content/handlers.js — what Koda's key can do (ADR 0037).
 *
 * The routes under /api/agent-content/v1/ are the Drafts stage's own routes
 * (cms/drafts-handlers.js) and the public reads (public-reads.js), reached
 * with the agent key instead of an admin sign-in. Nothing is reimplemented:
 * the key guard verifies the key and the route's capability, then the Drafts
 * handlers run with that identity in the role guard's place, so a draft Koda
 * writes gets the same field allow-list, size caps, etag protection, title
 * dedup, refusals and audit rows the owner's own page gets, with
 * `koda (agent)` as createdBy and updatedBy and `draftOrigin: 'agent'`.
 *
 * What a key cannot do is what the Drafts routes cannot do: set a slug, a
 * workflow field or anything a public read keys on, unpublish, or touch
 * anything live (drafts.js DRAFT_INVARIANTS and the refusals in
 * drafts-stage.js). There is no route for it to call. Scheduling and
 * publishing (ADR 0050) are two switches every key starts with off; when on,
 * they run the schedule routes and the publish pipeline a person runs, every
 * gate included (publishing.js). The writing guide (writing-guide.js) is a
 * read every key may make.
 */
import { createDraftsHandlers } from '../cms/drafts-handlers.js';
import { DRAFT_ORIGINS } from '../cms/drafts-stage.js';
import { MAX_DRAFT_BODY_BYTES } from '../cms/drafts.js';
import { MAX_LISTED_DRAFTS } from '../cms/drafts-handlers.js';
import { createPublicReadHandlers } from '../public-reads.js';
import { createCaptureHandlers } from '../brain-capture/handlers.js';
import { errorResponse } from '../http/error-response.js';
import { describePolicy } from './admin-access.js';
import { API_BASE_PATH, REQUESTS_PER_MINUTE, enabledCapabilities } from './keys.js';
import { createAgentPublishing } from './publishing.js';
import { createGuidelinesLoader } from '../writing-guidelines/library.js';
import { WRITING_GUIDE_VERSION, writingGuide } from './writing-guide.js';

/** What the transition audit rows record as the credential for each agent key's moves. */
export const AGENT_AUTH_METHOD = 'agent_key';

/** The ideaOrigin a draft Koda creates carries when Koda names none (taxonomy.js DEFAULT_IDEA_ORIGINS). */
export const AGENT_DEFAULT_IDEA_ORIGIN = 'ai-recommendation';

/** The surface, as the status route describes it to the connector. Method, path and the capability each needs. */
export const ENDPOINTS = Object.freeze([
  ['GET', 'status', null],
  ['GET', 'drafts', 'drafts.read'],
  ['GET', 'drafts/{id}', 'drafts.read'],
  ['POST', 'drafts', 'drafts.write'],
  ['POST', 'drafts/from-markdown', 'drafts.write'],
  ['PUT', 'drafts/{id}', 'drafts.write'],
  ['POST', 'drafts/{id}/send-to-review', 'drafts.review'],
  ['POST', 'drafts/{id}/back-to-drafts', 'drafts.review'],
  ['GET', 'published', 'published.read'],
  ['GET', 'published/{slugOrId}', 'published.read'],
  ['GET', 'writing-guide', null],
  ['GET', 'content/{id}/readiness', 'drafts.read'],
  ['GET', 'calendar', 'calendar.schedule'],
  ['POST', 'content/{id}/schedule', 'calendar.schedule'],
  ['POST', 'content/{id}/unschedule', 'calendar.schedule'],
  ['POST', 'content/{id}/publish', 'posts.publish'],
  ['POST', 'brain/candidates', 'brain.capture'],
  ['GET', 'brain/candidates/{receiptId}', 'brain.capture'],
]);

const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** The same answer, never kept by a browser or a proxy: for the routes ADR 0050 added. */
const privateJson = (status, body) => {
  const response = json(status, body);
  return { ...response, headers: { ...response.headers, 'Cache-Control': 'private, no-store' } };
};

/** The limits the status route states, so the connector can read them instead of guessing. */
export const LIMITS = Object.freeze({
  requestsPerMinute: REQUESTS_PER_MINUTE,
  maxBodyBytes: MAX_DRAFT_BODY_BYTES,
  maxListedDrafts: MAX_LISTED_DRAFTS,
});

/**
 * Is the key's "Read drafts" switch on, on its own record? A switch the record
 * never stored takes that key's starting value (keys.js capabilitySwitches):
 * on for Koda's, on for Claude's only for the draft switches.
 */
const canRead = (record) => enabledCapabilities(record || {}).includes('drafts.read');

/**
 * The same answer without the draft's text. On every draft summary the answer
 * carries (`draft`, or `current` on a stale write), `fields` (the eight
 * editor fields, body included) is replaced by `bodyWithheld: true` when it
 * was there, and `previewUrl` is nulled whenever it is there, because the
 * signed preview link shows the body to whoever holds it and would hand back
 * what the switch withholds. The summary fields (id, title, stage, etag,
 * actions) and `editUrl` (an admin sign-in, not a token) stay, because a
 * caller that may write needs the etag to write again.
 */
export function withoutBody(response) {
  if (!response || typeof response.body !== 'string') return response;
  let parsed;
  try {
    parsed = JSON.parse(response.body);
  } catch {
    return response;
  }
  if (!parsed || typeof parsed !== 'object') return response;
  let changed = false;
  const next = { ...parsed };
  for (const key of ['draft', 'current']) {
    const summary = parsed[key];
    if (!summary || typeof summary !== 'object' || Array.isArray(summary)) continue;
    const { fields: _withheld, ...rest } = summary;
    const redacted = {
      ...rest,
      ...('fields' in summary ? { bodyWithheld: true } : {}),
      ...('previewUrl' in rest ? { previewUrl: null } : {}),
    };
    if ('fields' in summary || 'previewUrl' in rest) {
      next[key] = redacted;
      changed = true;
    }
  }
  return changed ? { ...response, body: JSON.stringify(next) } : response;
}

/**
 * @param {object} deps
 * @param {{ authenticate: Function, requireCapability: Function }} deps.guard
 * @param {object} deps.store the Drafts routes' store (drafts-handlers.js createDraftsHandlers)
 * @param {{ queryDocs: Function, readDoc: Function }} deps.publicStore the public reads' store
 * @param {(contentId: string, params: object, reads: { readDoc: Function }) => Promise<object>} [deps.processPublish]
 *   the publish pipeline (publish.js processPublishContent) over the given readDoc, for `posts.publish`
 * @param {(contentId: string) => Promise<unknown>} [deps.onContentDeleted]
 * @param {object} [deps.captureStore] the capture routes' store (brain-capture/handlers.js), for `brain.capture`
 * @param {Function} [deps.queueRouting] writes a stored capture's routing job (brain-capture/route-job.js)
 * @param {Record<string, string | undefined>} [deps.env]
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.uuid]
 * @param {object} [deps.log]
 * @param {(log: object) => Promise<object>} [deps.loadGuidelines] one for the process, so a failed read has a last text to fall back on
 */
export function createAgentContentHandlers({
  guard,
  store,
  publicStore,
  processPublish = null,
  onContentDeleted = null,
  captureStore = null,
  queueRouting = null,
  env = process.env,
  now,
  uuid,
  log = {},
  loadGuidelines = createGuidelinesLoader({ store }),
}) {
  const published = createPublicReadHandlers({ store: publicStore });
  const captures = createCaptureHandlers({
    store: captureStore || noCaptureStore,
    queueRouting,
    env,
    ...(now ? { now } : {}),
  });
  const publishing = createAgentPublishing({
    store,
    processPublish: processPublish || noPublisher,
    now: now || (() => new Date()),
  });

  // Every route: the key's gates and the route's capability first, inside
  // the try, so a store fault in the guard (the key read, the counter) is the
  // repository's content-free 500 and never a throw into the host; then the
  // work. The Drafts handlers are created per request with a guard that
  // hands back the identity already verified here, so nothing is checked
  // twice and nothing is counted twice.
  const guarded = (what, check, work) => async (request, context) => {
    try {
      const auth = await check(request);
      if (auth.error) return auth.error;
      return await work(request, context, auth);
    } catch (error) {
      return errorResponse(context, `Failed to ${what}`, error, 500);
    }
  };
  const withCapability = (capability, what, work) =>
    guarded(what, (request) => guard.requireCapability(request, capability), work);

  const draftsFor = (auth) =>
    createDraftsHandlers({
      guard: { requireRole: async () => ({ user: auth.user, role: 'editor', error: null }) },
      store,
      onContentDeleted,
      ...(now ? { now } : {}),
      ...(uuid ? { uuid } : {}),
      log,
      origin: DRAFT_ORIGINS.agent,
      defaultIdeaOrigin: AGENT_DEFAULT_IDEA_ORIGIN,
      authMethod: AGENT_AUTH_METHOD,
    });

  /**
   * A Drafts route under one capability. A write, review or delete answers
   * with the draft as the page would see it, body included; a key whose
   * "Read drafts" switch is off is told the outcome without the text, so the
   * read switch means what it says even for a caller that may write.
   */
  const draftRoute = (capability, what, action) =>
    withCapability(capability, what, async (request, context, auth) => {
      const response = await draftsFor(auth)[action](request, context);
      return capability !== 'drafts.read' && !canRead(auth.record) ? withoutBody(response) : response;
    });

  return {
    /** GET status — the harmless first call the connector makes: who this is and what the key may do. */
    status: guarded('read the agent status', (request) => guard.authenticate(request), async (request, context, auth) =>
      json(200, {
        ok: true,
        agent: auth.user.agent,
        keyHint: auth.record.keyHint || null,
        capabilities: enabledCapabilities(auth.record),
        limits: LIMITS,
        basePath: `/api/${API_BASE_PATH}`,
        endpoints: ENDPOINTS.map(([method, path, capability]) => ({ method, path, capability })),
        adminAccess: describePolicy(auth.record),
      }),
    ),
    listDrafts: draftRoute('drafts.read', 'list the drafts', 'list'),
    getDraft: draftRoute('drafts.read', 'read the draft', 'get'),
    createDraft: draftRoute('drafts.write', 'create the draft', 'create'),
    createDraftFromMarkdown: draftRoute('drafts.write', 'create the draft from the markdown file', 'createFromMarkdown'),
    saveDraft: draftRoute('drafts.write', 'save the draft', 'update'),
    sendToReview: draftRoute('drafts.review', 'send the draft to review', 'sendToReview'),
    backToDrafts: draftRoute('drafts.review', 'move the article back to Drafts', 'backToDrafts'),
    listPublished: withCapability('published.read', 'list the published posts', (request, context) =>
      published.listContent(request, context),
    ),
    getPublished: withCapability('published.read', 'read the published post', (request, context) =>
      published.getContent(request, context),
    ),
    /** GET writing-guide — how to write for the site, with the owner's own guidelines in use; every key may read it. */
    writingGuide: guarded('read the writing guide', (request) => guard.authenticate(request), async () => {
      const files = await loadGuidelines(log);
      return privateJson(200, {
        version: WRITING_GUIDE_VERSION,
        format: 'markdown',
        guide: writingGuide({ files }),
        guidelines: Object.values(files).filter(Boolean).map(({ name, version }) => ({ file: name, version })),
      });
    }),
    checkReadiness: withCapability('drafts.read', 'check whether the post is ready to publish', (request) =>
      publishing.readiness(request),
    ),
    readCalendar: withCapability('calendar.schedule', 'read the content calendar', (request) =>
      publishing.calendar(request),
    ),
    schedulePost: withCapability('calendar.schedule', 'schedule the post', (request, context, auth) =>
      publishing.schedule(request, context, auth),
    ),
    unschedulePost: withCapability('calendar.schedule', 'unschedule the post', (request, context, auth) =>
      publishing.unschedule(request, context, auth),
    ),
    publishPost: withCapability('posts.publish', 'publish the post', (request, context, auth) =>
      publishing.publish(request, context, auth),
    ),
    submitCandidate: withCapability('brain.capture', 'store the capture', (request, context, auth) =>
      captures.submit(request, context, auth),
    ),
    candidateStatus: withCapability('brain.capture', 'read the capture receipt', (request, context, auth) =>
      captures.status(request, context, auth),
    ),
  };
}

/** The publisher a handler set built without one answers with: nothing is published. */
async function noPublisher() {
  return { error: 'Publishing is not wired on this route.' };
}

/** The store a handler set built without a capture store answers with: every call fails, so nothing is stored. */
const noCaptureStore = Object.freeze({
  readDoc: async () => {
    throw new Error('capture store not wired');
  },
  createDoc: async () => {
    throw new Error('capture store not wired');
  },
  incrementIf: async () => {
    throw new Error('capture store not wired');
  },
  replaceDocIfMatch: async () => {
    throw new Error('capture store not wired');
  },
});
