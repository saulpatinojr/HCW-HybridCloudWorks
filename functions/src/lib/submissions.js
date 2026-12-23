/**
 * Public content submissions: validation, document composition, and the
 * anonymous quota.
 *
 * Replaces four frontend pages that `addDoc` straight into the `content`
 * collection from the browser (pages/submissions/*.jsx). That path had no
 * server-side validation at all — the length caps and URL checks lived only in
 * React state, so anyone with the Firestore config could write arbitrary
 * documents into the review pipeline. This module is the server-side contract
 * those pages should always have had.
 *
 * Field parity matters more than elegance here: the review pipeline
 * (contentStatus 'ingested', Live false, the Title/Summary casing duplicates)
 * is consumed by the admin queue and publish path as-is, so the composed
 * document reproduces what the pages wrote — including the duplicated
 * casing — rather than tidying it and silently breaking the queue.
 */

import { AuthoredError } from './http/error-response.js';
import { sanitizeSubmittedHtml } from './sanitize-html.js';
import { isLostWriteRace, isPreconditionFailed } from './cosmos-precondition.js';

/** Mirrors MAX_CONTENT_LENGTH in the submission pages. */
export const MAX_CONTENT_LENGTH = 50000;
/** Longest overview taken in, markup included; more is refused before it is cleaned. */
export const MAX_RAW_OVERVIEW_LENGTH = 4 * MAX_CONTENT_LENGTH;
/** Largest request read. The cleaning below is slow on megabytes, and anyone may send one. */
export const MAX_SUBMISSION_BYTES = 1024 * 1024;
export const MAX_TITLE_LENGTH = 200;
export const MAX_SUMMARY_LENGTH = 2000;
export const MAX_URL_LENGTH = 2048;
export const MAX_TAGS = 12;

/** Mirrors VALID_URL_RE in the submission pages. */
const VALID_URL_RE = /^https?:\/\/.+\..+/;

/** Anonymous submissions per hashed client per rolling hour. */
export const SUBMISSIONS_PER_HOUR = 5;
const WINDOW_MS = 60 * 60 * 1000;

/**
 * Per-type contract. Providers are per-page in the source
 * (pages/submissions/*.jsx) and deliberately not merged into one set — a
 * 'framework' submission claiming provider 'Github' was never possible in the
 * UI and should not become possible through the API.
 *
 * Each list is the PROVIDER_OPTIONS of its page, exactly. Until the Docker
 * provider fix, the framework and coder_corner lists here were each other's:
 * the Frameworks form offers AWS, Azure and GCP and the Coder Corner form
 * GitHub, Terraform and Docker, so every submission from either form was
 * refused with "cloudProvider must be one of". Docker joined the blog and
 * Coder Corner forms in #775 and only now the lists that accept them.
 * submissions.test.js reads the pages and holds these to them.
 */
export const SUBMISSION_TYPES = Object.freeze({
  blog: {
    publishTarget: 'blog',
    providers: ['Azure', 'Aws', 'Gcp', 'Github', 'Terraform', 'Finops', 'Docker'],
    requires: ['title', 'summary', 'content'],
    optional: ['tags', 'sourceUrl'],
  },
  architecture: {
    publishTarget: 'architecture',
    providers: ['AWS', 'Azure', 'GCP', 'FinOps'],
    requires: ['title', 'summary', 'overviewHtml'],
    optional: [
      'tags',
      'category',
      'complexity',
      'diagramUrl',
      'components',
      'estimatedMonthlyCost',
    ],
  },
  framework: {
    publishTarget: 'framework',
    providers: ['AWS', 'Azure', 'GCP'],
    requires: ['title', 'summary', 'overviewHtml'],
    optional: [
      'tags',
      'category',
      'complexity',
      'docLink',
      'commandExample',
      'keyPillars',
      'patterns',
    ],
  },
  coder_corner: {
    publishTarget: 'coder_corner',
    providers: ['Github', 'Terraform', 'Docker'],
    requires: ['title', 'summary', 'content', 'language'],
    optional: ['tags', 'repoUrl', 'codeSnippet', 'explanation'],
  },
});

const str = (v) => (typeof v === 'string' ? v.trim() : '');

function checkUrl(value, field) {
  if (!value) return null;
  if (value.length > MAX_URL_LENGTH) return `${field} is too long`;
  if (!VALID_URL_RE.test(value)) return `${field} is not a valid http(s) URL`;
  return null;
}

/** The title and summary rules: both present, both under their caps. */
function titleSummaryError(title, summary) {
  if (!title) return 'Title is required';
  if (title.length > MAX_TITLE_LENGTH) return 'Title is too long';
  if (!summary) return 'Summary is required';
  if (summary.length > MAX_SUMMARY_LENGTH) return 'Summary is too long';
  return null;
}

/** The provider must be one this submission type's page offers. */
function providerError(spec, provider) {
  if (spec.providers.includes(provider)) return null;
  return `cloudProvider must be one of: ${spec.providers.join(', ')}`;
}

/**
 * A long field (content or overview), when this submission type requires it:
 * present and under the cap. Null when the type does not require it.
 */
function longFieldError(spec, field, value, label) {
  if (!spec.requires.includes(field)) return null;
  if (!value) return `${label} is required`;
  if (value.length > MAX_CONTENT_LENGTH) {
    return `${label} must be under ${MAX_CONTENT_LENGTH / 1000}KB`;
  }
  return null;
}

/** The fields this submission type requires beyond title and summary. */
function requiredBodyError(spec, { content, overviewHtml, language }) {
  const languageMissing = spec.requires.includes('language') && !language;
  return (
    longFieldError(spec, 'content', content, 'Content') ||
    longFieldError(spec, 'overviewHtml', overviewHtml, 'Overview') ||
    (languageMissing ? 'Language is required' : null)
  );
}

/** The optional links, each checked only when it is filled in. */
function urlFieldsError(body) {
  for (const field of ['sourceUrl', 'diagramUrl', 'docLink', 'repoUrl']) {
    const err = checkUrl(str(body[field]), field);
    if (err) return err;
  }
  return null;
}

/**
 * Validate a raw request body against the per-type contract.
 *
 * @returns {{ error: string } | { value: object }}
 */
export function validateSubmission(body) {
  if (!body || typeof body !== 'object') return { error: 'Body must be a JSON object' };

  const type = str(body.type);
  const spec = SUBMISSION_TYPES[type];
  if (!spec) {
    return { error: `type must be one of: ${Object.keys(SUBMISSION_TYPES).join(', ')}` };
  }

  const title = str(body.title);
  const summary = str(body.summary);
  const provider = str(body.cloudProvider || body.provider);
  const content = str(body.content);
  // Sanitized here, not merely on render. This field arrives anonymously and
  // is eventually rendered with dangerouslySetInnerHTML on a public template;
  // sanitizing at ingest makes safety a property of the stored data rather
  // than of one component's rendering choice (T-408).
  //
  // The length check below therefore measures the SANITIZED value: the cap
  // exists to bound what is stored, and measuring the input would let a
  // payload of stripped markup pass a check the stored string never met.
  // The far looser check before it keeps that from being a way to make the
  // server clean megabytes: the hourly quota is only counted after this.
  const rawOverview = str(body.overviewHtml);
  if (rawOverview.length > MAX_RAW_OVERVIEW_LENGTH) return { error: 'Overview is too long' };
  const overviewHtml = sanitizeSubmittedHtml(rawOverview);

  // Checked in this order, and the first broken rule is the answer.
  const error =
    titleSummaryError(title, summary) ||
    providerError(spec, provider) ||
    requiredBodyError(spec, { content, overviewHtml, language: str(body.language) }) ||
    urlFieldsError(body);
  if (error) return { error };

  let tags = Array.isArray(body.tags) ? body.tags : str(body.tags).split(',');
  tags = tags.map(str).filter(Boolean).slice(0, MAX_TAGS);

  return {
    value: {
      type,
      spec,
      title,
      summary,
      provider,
      content,
      overviewHtml,
      tags,
      language: str(body.language),
      category: str(body.category),
      complexity: str(body.complexity),
      sourceUrl: str(body.sourceUrl),
      diagramUrl: str(body.diagramUrl),
      docLink: str(body.docLink),
      repoUrl: str(body.repoUrl),
      codeSnippet: str(body.codeSnippet),
      explanation: str(body.explanation),
      commandExample: str(body.commandExample),
    },
  };
}

function slugify(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

/**
 * Compose the `content` document for a validated submission.
 *
 * Field parity with the four pages is deliberate, duplicated casing included —
 * the admin queue reads Title/Summary and the publish path reads
 * title/summary, and this is not the place to fix that.
 */
export function composeSubmissionDoc(value, { nowIso = new Date().toISOString(), id } = {}) {
  const base = {
    id: id ?? `sub-${slugify(value.title).slice(0, 60)}-${Date.now().toString(36)}`,
    type: value.type,
    contentStatus: 'ingested',
    storageCollection: 'content',
    publishTarget: value.spec.publishTarget,
    Live: false,
    approvedForBlog: false,
    source: 'template-form',
    submittedVia: 'public-api',
    slug: slugify(value.title),
    title: value.title,
    Title: value.title,
    summary: value.summary,
    Summary: value.summary,
    cloudProvider: value.provider,
    tags: value.tags,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const typeFields = TYPE_FIELDS[value.type];
  /* c8 ignore next 3 -- unreachable: validateSubmission rejects unknown types */
  if (!typeFields) {
    throw new Error(`Unhandled submission type: ${value.type}`);
  }
  return { ...base, ...typeFields(value) };
}

/** The body fields the blog and Coder Corner pages both wrote, casing duplicates included. */
const contentFields = (value) => ({
  content: value.content,
  Content: value.content,
  postContent: value.content,
});

/** The fields each submission type adds to the shared base document, by type. */
const TYPE_FIELDS = Object.freeze({
  blog: (value) => ({
    ...contentFields(value),
    sourceUrl: value.sourceUrl,
  }),
  coder_corner: (value) => ({
    ...contentFields(value),
    category: 'Coder Corner',
    language: value.language,
    repoUrl: value.repoUrl,
    codeSnippet: value.codeSnippet,
    explanation: value.explanation,
    tags: ['coder-corner', value.provider.toLowerCase(), ...value.tags]
      .filter(Boolean)
      .slice(0, MAX_TAGS),
  }),
  architecture: (value) => ({
    category: value.category,
    complexity: value.complexity,
    diagramUrl: value.diagramUrl,
    overviewHtml: value.overviewHtml,
  }),
  framework: (value) => ({
    category: value.category,
    complexity: value.complexity,
    docLink: value.docLink,
    overviewHtml: value.overviewHtml,
    commandExample: value.commandExample,
  }),
});

/**
 * How many times a request will re-evaluate the quota after losing a race.
 *
 * Every loss means another request from the SAME key won, so the counter moved
 * and re-reading is the honest thing to do. The ceiling exists because losing
 * repeatedly is itself evidence of a burst from one client: exhausting it is
 * treated as being over quota, which is the answer a burst deserves and is the
 * safe direction to be wrong in.
 */
const QUOTA_MAX_ATTEMPTS = 4;

/**
 * The anonymous quota is spent. Its sentence is written here for the visitor
 * and names nothing behind the site, so a public route may answer with it
 * (`authoredMessage`, #945).
 */
export class SubmissionRateLimitError extends AuthoredError {
  /** One fixed sentence, code SUBMISSION_RATE_LIMIT. */
  constructor() {
    super('Submission rate limit exceeded — try again later', { code: 'SUBMISSION_RATE_LIMIT' });
  }
}

/**
 * The refusal enforceSubmissionQuota throws.
 *
 * @returns {SubmissionRateLimitError}
 */
function rateLimitError() {
  return new SubmissionRateLimitError();
}

/**
 * Step 1 of the quota: the in-window, under-the-limit case, as one
 * server-side compare-and-increment. True when the request was counted;
 * false when only a read can say what happened (no document yet, or the
 * window rolled over, or the limit is reached).
 */
async function tryIncrementInWindow(store, key, { windowFloor, limit }) {
  try {
    await store.incrementIf('submission_quota', key, {
      path: '/count',
      value: 1,
      condition: 'FROM c WHERE c.windowStartMs > @windowFloor AND c.count < @limit',
      conditionValues: { windowFloor, limit },
    });
    return true;
  } catch (err) {
    // 404: no document yet. 412: the predicate failed — either the window
    // rolled over or we are genuinely at the limit, and only a read can say
    // which. Anything else is a real fault and must not be swallowed into
    // "allowed".
    if (err?.code !== 404 && !isPreconditionFailed(err)) throw err;
    return false;
  }
}

/**
 * Step 2 of the quota: read the counter, refuse when it is full, otherwise
 * create it or start a new window. True when this request's write won;
 * false when another request wrote first, so the caller goes around again.
 *
 * @throws {SubmissionRateLimitError} when the counter is already at the limit
 */
async function tryStartOrResetWindow(store, key, { now, limit }) {
  const existing = await store.readDoc('submission_quota', key, key);
  const windowStartMs = Number(existing?.windowStartMs) || 0;
  // Absence is checked explicitly rather than through `now - 0 < WINDOW_MS`:
  // the source's arithmetic-only form happens to work because real epoch
  // milliseconds dwarf the window, which is a coincidence, not a contract.
  const inWindow = existing != null && now - windowStartMs < WINDOW_MS;
  const count = inWindow ? Number(existing?.count) || 0 : 0;

  if (count >= limit) throw rateLimitError();

  const updatedAt = new Date(now).toISOString();
  try {
    if (existing == null) {
      await store.createDoc('submission_quota', {
        id: key,
        windowStartMs: now,
        count: 1,
        updatedAt,
      });
    } else {
      // Spread `existing` so its `_etag` rides along — that is what makes the
      // replace conditional, and what gives a concurrent resetter a 412
      // instead of a silent overwrite.
      await store.replaceDocIfMatch('submission_quota', {
        ...existing,
        id: key,
        windowStartMs: inWindow ? windowStartMs : now,
        count: count + 1,
        updatedAt,
      });
    }
    return true;
  } catch (err) {
    // 409: someone else created it first. 412: someone else wrote it between
    // our read and our write. Both mean the document now says something we
    // have not seen, so go around again rather than assuming.
    if (!isLostWriteRace(err)) throw err;
    return false;
  }
}

/**
 * Enforce the rolling-hour anonymous quota.
 *
 * Same shape as Site-Main's enforceAnonymousExportRateLimit
 * (cloud-tools.js:417): a per-key counter document, reset when the window
 * lapses. The container carries a TTL (see migration-manifest
 * CONTAINER_TTL_SECONDS) so stale counters age out on their own.
 *
 * **What this used to be, and why it was worse than its own comment claimed.**
 * Read the count, compare it, upsert count + 1 — three separate operations with
 * nothing joining them. The comment here said the resulting race could
 * under-count "by at most the number of truly simultaneous requests from ONE
 * client", as though that were a small number. It is the attacker's choice of
 * number: 200 concurrent POSTs all read `count: 0`, all pass the check, and all
 * write `count: 1`, so 200 land in the review queue against a limit of 5 — and
 * because the counter ends at 1 rather than 200, the trick repeats every burst
 * instead of once an hour (T-204).
 *
 * **The shape of the fix.** There are two distinct situations and they need
 * different primitives, which is why this is not one operation:
 *
 *  1. *In-window, under the limit* — the overwhelmingly common accepted case.
 *     One `incrementIf`: a server-side compare-and-increment, so concurrent
 *     callers serialize on the document and exactly `limit` of them pass. No
 *     read, no ETag, no retry.
 *  2. *No document yet, or the window has rolled over* — the predicate cannot
 *     express "reset to 1", so this path reads, decides, and writes with a
 *     primitive that has a loser (`createDoc` 409 / `replaceDocIfMatch` 412).
 *     The loser goes back to (1), where the winner's document now exists.
 *
 * The bound is exact in both directions and does not depend on timing: under a
 * burst of any size against a fresh key, five requests are accepted.
 *
 * @param {{readDoc: Function, incrementIf: Function, createDoc: Function, replaceDocIfMatch: Function}} store
 * @param {string} key hashed client identity (client-identity.js anonymousKey)
 * @param {{ now?: number, limit?: number }} [options]
 * @throws {SubmissionRateLimitError} code SUBMISSION_RATE_LIMIT when over quota
 */
export async function enforceSubmissionQuota(
  store,
  key,
  { now = Date.now(), limit = SUBMISSIONS_PER_HOUR } = {}
) {
  // `>` rather than `>=` so this matches the `now - windowStartMs < WINDOW_MS`
  // test below exactly: a document stamped precisely one window ago is out.
  const windowFloor = now - WINDOW_MS;

  for (let attempt = 0; attempt < QUOTA_MAX_ATTEMPTS; attempt += 1) {
    if (await tryIncrementInWindow(store, key, { windowFloor, limit })) return;
    if (await tryStartOrResetWindow(store, key, { now, limit })) return;
  }

  throw rateLimitError();
}
