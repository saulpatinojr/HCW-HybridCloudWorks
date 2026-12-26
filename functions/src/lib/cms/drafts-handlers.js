/**
 * drafts-handlers.js — the routes behind /admin/drafts (owner request
 * 2026-10-03). What a draft is and which moves are allowed is ./drafts.js
 * and ./drafts-stage.js; this is the store and the HTTP shape.
 *
 *   GET    cms/drafts                       the list (no bodies)
 *   POST   cms/drafts                       a new draft { fields }
 *   POST   cms/drafts/from-markdown         a whole markdown file → a draft { markdown, origin }
 *   POST   cms/drafts/suggest               three titles or subtitles for the text sent; saves nothing (drafts-suggest.js)
 *   GET    cms/drafts/{id}                  one draft, with its body
 *   PUT    cms/drafts/{id}                  save { fields, etag }
 *   DELETE cms/drafts/{id}                  delete { etag }
 *   POST   cms/drafts/{id}/send-to-review   drafting → in_review { etag }
 *   POST   cms/drafts/{id}/back-to-drafts   in_review → drafting { etag }
 *   POST   cms/drafts/{id}/writer           the AI writer { etag, action } (drafts-writer.js)
 *
 * Every route is behind requireRole at editor, the role that creates and
 * reviews content everywhere else (createContentItem, transitionContentStatus,
 * the repository import before this, since removed).
 *
 * TWO TABS CANNOT OVERWRITE EACH OTHER. Every write that changes an existing
 * draft — save, delete, both transitions — carries the `etag` of the version
 * the page is showing, is refused before any write when the stored version is
 * already newer, and is written conditioned on that etag (patchDoc's ifMatch,
 * deleteDocIfMatch) so a write landing in between turns into a refusal rather
 * than an overwrite. The refusal is a 412 with `code: 'CONFLICT'` and the
 * current version's summary, which the page uses to offer a reload.
 *
 * AUDIT. One row per action, written after the work and best-effort (as
 * set-slug.js and the original import did), so a failed audit write cannot
 * turn a completed save into a 500 that invites a retry. The transitions also
 * write the `audits` status_transition row transitionContentStatus writes.
 */
import { randomUUID } from "node:crypto";
import { readJsonBodyWithin } from "../http/bounded-body.js";
import {
  authoredMessage,
  errorCode,
  errorFacts,
  errorResponse,
  isAuthoredError,
} from "../http/error-response.js";
import {
  DRAFTS_STAGE_STATUS,
  REVIEW_STATUS,
  backToDraftsRefusal,
  buildBackToDraftsPatch,
  buildDraftUpdate,
  buildNewDraftDocument,
  buildSendToReviewPatch,
  comesFromDrafts,
  deleteRefusal,
  saveRefusal,
  sendToReviewRefusal,
  stageOf,
  toDraftSummary,
  toDraftView,
  validateDraftFields,
} from "./drafts.js";
import {
  MAX_REQUEST_BYTES,
  isMarkdownTooLarge,
  markdownDraftContentId,
  parseMarkdownDraft,
  readMarkdownRequest,
} from "./drafts-markdown.js";
import { planWriterAction } from "./drafts-writer.js";
import { suggestLines } from "./drafts-suggest.js";
import { buildDedupFields, normalizeTitleForDedup } from "./content-dedup.js";
import { PREVIEWABLE_STATUSES, previewPathFor } from "../public-preview.js";
import { normalizeCurrentStatusForBlogOnly } from "./content-update-validation.js";
import {
  TaxonomyFieldError,
  validateTaxonomyFieldsWithStore,
} from "./taxonomy-fields.js";
import {
  OriginRefForbiddenError,
  defaultIdeaOriginFor,
  answerForCaller,
  hiddenOriginPages,
  stripHiddenOrigins,
  resolveOriginRef,
} from "../page-links/origin-ref.js";
import { isAlreadyExists, isPreconditionFailed } from "../cosmos-precondition.js";

/** Who to record as the editor: the first identity the sign-in carries. */
export const editorOf = (user = {}) =>
  [user.email, user.preferred_username, user.oid, user.sub].find(Boolean) ||
  "admin";

/**
 * A published article already carrying this title, at any date, other than
 * `selfId`. The dedup gate's seven-day title window does not see older
 * hand-pasted posts, and writing or sending one of those must not queue a
 * second copy of a live article.
 */
export async function publishedWithTitle(store, title, selfId = null) {
  const { normalizedTitle } = buildDedupFields({ title });
  if (!normalizedTitle) return null;
  const rows = await store.queryDocs(
    "content",
    "SELECT TOP 5 c.id, c.contentStatus, c.Live FROM c WHERE c.normalizedTitle = @title",
    [{ name: "@title", value: normalizedTitle }],
  );
  const isPublished = (row) =>
    row.Live === true || row.contentStatus === "published";
  return rows.find((row) => row.id !== selfId && isPublished(row)) || null;
}

/** Rows the list returns. The Drafts stage is one person's desk; this is generous. */
export const MAX_LISTED_DRAFTS = 200;
/** Content ids are UUIDs; migrated ones are Firestore ids. Neither has anything else. */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

const json = (status, body) => ({
  status,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const refused = ({ status, code, error }, extra = {}) =>
  json(status, { ok: false, code, error, ...extra });

const LIST_PROJECTION = [
  "c.id",
  "c.Title",
  "c.title",
  "c.Summary",
  "c.summary",
  "c.contentStatus",
  "c.Live",
  "c.draftOrigin",
  "c.originRef",
  "c.kind",
  "c.ideaOrigin",
  "c.type",
  "c.source",
  "c.repoPath",
  "c.updatedAt",
  'c["Created At"]',
  "c._etag",
].join(", ");

/**
 * Every document the page shows: the drafts, and anything that came from
 * Drafts (written or imported here, or put In Review by the original import —
 * `repoPath`). Bounded, projected, no bodies.
 */
export const LIST_QUERY =
  `SELECT TOP ${MAX_LISTED_DRAFTS} ${LIST_PROJECTION} FROM c ` +
  "WHERE c.contentStatus = @drafting OR IS_DEFINED(c.draftOrigin) OR IS_DEFINED(c.repoPath)";

const TOO_LARGE = {
  status: 413,
  code: "TOO_LARGE",
  error:
    "That file is too large to be a draft (at most about 272 KB: a 256 KB article and its front matter). Nothing was saved.",
};
const REQUEST_TOO_LARGE = {
  status: 413,
  code: "TOO_LARGE",
  error:
    "That request is too large to be a draft (the body is capped at 256 KB). Nothing was saved.",
};
const NOT_FOUND = { status: 404, code: "NOT_FOUND", error: "No such draft." };
const BAD_ID = {
  status: 400,
  code: "BAD_ID",
  error: "A draft id is required.",
};
const ETAG_REQUIRED = {
  status: 400,
  code: "ETAG_REQUIRED",
  error:
    "etag is required: send the etag of the version you are looking at (reload the draft).",
};
const CONFLICT_MESSAGE =
  "This draft changed in another tab or on another device since you opened it. Nothing was saved; reload it to see the latest version.";

/** Thrown inside a handler to answer with a refusal; the route wrapper turns it into the response. */
class Refusal extends Error {
  constructor(refusal, extra = {}) {
    super(refusal.error);
    this.response = refused(refusal, extra);
  }
}

/** Throw when `refusal` is set: a refusal is an answer, not a branch every handler repeats. */
const refuseIf = (refusal, extra) => {
  if (refusal) throw new Refusal(refusal, extra);
};

/**
 * A typed request's JSON body, read under the same byte bound as a markdown
 * file (MAX_REQUEST_BYTES: the body cap, the front matter allowance, and the
 * doubling JSON escaping can cost), so an oversize save is refused as its
 * bytes arrive instead of being buffered whole and parsed first.
 */
async function readBody(request) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  refuseIf(read.tooLarge && REQUEST_TOO_LARGE);
  return read.body;
}

/**
 * The JSON body, read with a byte limit: the bytes are counted as they arrive
 * and the read is abandoned the moment the total passes `maxBytes`, so an
 * oversize body is never buffered whole or parsed. A declared Content-Length
 * over the limit is refused first, without reading anything; a missing or
 * false one changes nothing, because the count is of the bytes received.
 * A request with no readable stream (the test doubles) falls back to
 * request.json(). Unparseable JSON reads as {}, as readBody does.
 */
async function readBodyWithin(request, maxBytes) {
  const read = await readJsonBodyWithin(request, maxBytes);
  refuseIf(read.tooLarge && TOO_LARGE);
  return read.body;
}

function readId(request) {
  const id = String(request.params?.id || "");
  refuseIf(!ID_PATTERN.test(id) && BAD_ID);
  return id;
}

function readEtag(body) {
  const { etag } = body;
  const valid =
    typeof etag === "string" && etag.length > 0 && etag.length <= 200;
  refuseIf(!valid && ETAG_REQUIRED);
  return etag;
}

const isPreconditionFailure = (error) =>
  isPreconditionFailed(error) || error?.code === 404;

// ── the store, under the etag ──────────────────────────────────────────────
// Module-level functions over `deps` (the factory's injected store, clock,
// ids, log and counters), so each route below is one small function.

async function writeAudit(deps, container, row) {
  try {
    await deps.store.upsertDoc(container, {
      id: deps.uuid(),
      timestamp: deps.now().toISOString(),
      ...row,
    });
  } catch (error) {
    deps.log.error?.(`[drafts] ${container} row ${row.action} failed`, errorFacts(error));
  }
}

const audit = (
  deps,
  action,
  { user, request, contentId = null, title = "", details = {} },
) =>
  writeAudit(deps, "admin_audit_logs", {
    action,
    userId: user.oid || user.sub || null,
    userEmail: user.email || null,
    contentId,
    contentTitle: title,
    details,
    userAgent: request.headers?.get?.("user-agent") || null,
    compliance: {
      schemaVersion: 1,
      detailsSanitized: true,
      identityVerified: true,
    },
  });

/** The status_transition row createContentStatusTransitioner writes, for the same history. */
const auditTransition = (deps, { user, request, doc, from, to }) =>
  writeAudit(deps, "audits", {
    action: "status_transition",
    resourceType: "content",
    resourceId: doc.id,
    resourceTitle: doc.Title || doc.title || "",
    userId: user.oid || user.sub || editorOf(user),
    userName: user.name || null,
    userEmail: user.email || null,
    changes: {
      before: { contentStatus: from },
      after: { contentStatus: to },
      changedFields: ["contentStatus"],
      notes: "",
    },
    ipAddress: null,
    userAgent: request.headers?.get?.("user-agent") || null,
    metadata: {
      authMethod: deps.authMethod,
      reviewedBy: editorOf(user),
      via: "drafts",
    },
    compliance: {
      dataClassification: "internal",
      retentionMonths: 24,
      identityVerified: true,
    },
  });

/** The 412 a lost race answers, with what is stored now (or 404 if it is gone). Always throws. */
async function conflict(deps, id) {
  const latest = await deps.store.readDoc("content", id, id).catch(() => null);
  refuseIf(!latest && { ...NOT_FOUND, error: "This draft no longer exists." });
  throw new Refusal(
    { status: 412, code: "CONFLICT", error: CONFLICT_MESSAGE },
    { current: withLinks(deps, toDraftSummary(latest)) },
  );
}

/** A document this page may show, or the 404. */
async function readDraft(deps, id) {
  const doc = await deps.store.readDoc("content", id, id);
  refuseIf(!(doc && comesFromDrafts(doc)) && NOT_FOUND);
  return doc;
}

/**
 * The shared front half of every write to an existing draft: the id, the
 * etag, the document, that it belongs to this page, and that the page is
 * looking at the version that is stored.
 */
async function loadForWrite(deps, request) {
  const id = readId(request);
  const body = await readBody(request);
  const etag = readEtag(body);
  const current = await readDraft(deps, id);
  if (current._etag !== etag) await conflict(deps, id);
  return { id, body, etag, current };
}

/** patchDoc under the etag; a lost race becomes the 412. */
async function patchUnderEtag(deps, id, update, etag) {
  try {
    return await deps.store.patchDoc("content", id, update, { ifMatch: etag });
  } catch (error) {
    if (isPreconditionFailure(error)) await conflict(deps, id);
    throw error;
  }
}

async function deleteUnderEtag(deps, id, etag) {
  try {
    await deps.store.deleteDocIfMatch("content", id, etag);
  } catch (error) {
    if (isPreconditionFailure(error)) await conflict(deps, id);
    throw error;
  }
}

/** Counters after a delete; the change feed never delivers one (T-324). */
// Content-free: the error's code, never its message or the document id.
async function countersAfterDelete(deps, id, context) {
  if (!deps.onContentDeleted) return;
  await Promise.resolve(deps.onContentDeleted(id)).catch((error) =>
    context?.warn?.(
      `[drafts] the dashboard counters were not updated after a delete (${errorCode(error)})`,
    ),
  );
}

/** What an unexpected failure answers: a 500 naming the action, the cause in the log. */
function failure(context, what, error) {
  return errorResponse(context, `Failed to ${what}`, error, 500);
}

/**
 * A thrown refusal or input error is the answer it carries; anything else is
 * a 500. Input errors are authored (DraftInputError, TaxonomyFieldError, the
 * validators' ContentValidationError), so their sentence is the 400's (#945).
 *
 * @param {unknown} error - what the route threw
 * @param {object} context - invocation context, for the 500's log line
 * @param {string} what - the action, for the 500's sentence
 * @returns {{ status: number, headers: object, body: string }}
 */
function answerFor(error, context, what) {
  if (error instanceof Refusal) return error.response;
  if (error instanceof OriginRefForbiddenError) {
    return refused({
      status: 403,
      code: "FORBIDDEN",
      error: authoredMessage(error, `Could not ${what}.`),
    });
  }
  if (isAuthoredError(error)) {
    return refused({
      status: 400,
      code: "INVALID",
      error: authoredMessage(error, `Could not ${what}.`),
    });
  }
  return failure(context, what, error);
}

/**
 * The taxonomy fields of a save, checked against the stored lists (ADR 0033
 * §4). `current` lets a draft keep a since-disabled id through an edit of
 * other fields; a new draft or a move onto a disabled id is refused.
 */
async function checkedTaxonomy(deps, fields, current = null) {
  const checked = await validateTaxonomyFieldsWithStore(deps.store, fields, {
    existing: current,
  });
  return { ...fields, ...checked };
}

/**
 * A new draft's taxonomy, with the factory's default ideaOrigin when the
 * caller names none (the Agent Content API's `ai-recommendation`, ADR 0037).
 * The default goes through the same stored-list check as a caller's own
 * value, so an id the owner has disabled is not written; if the default is
 * refused, the draft is checked again without it and keeps the stage's
 * `manual`, because a classification is not a reason to refuse a draft.
 */
async function checkedTaxonomyWithDefault(deps, fields) {
  if (!deps.defaultIdeaOrigin || fields.ideaOrigin) {
    return checkedTaxonomy(deps, fields);
  }
  const defaulted = { ...fields, ideaOrigin: deps.defaultIdeaOrigin };
  try {
    return await checkedTaxonomy(deps, defaulted);
  } catch (error) {
    if (!(error instanceof TaxonomyFieldError)) throw error;
    return checkedTaxonomy(deps, fields);
  }
}

/** Every route: the guard, then the work. */
const route = (deps, what, work) => async (request, context) => {
  const auth = await deps.guard.requireRole(request, "editor");
  if (auth.error) return auth.error;
  // The agent key never sees where a draft came from for a Page it may not
  // read (page-links/origin-ref.js), in any answer: a refusal such as a
  // conflict carries the draft's current summary too (review of #1891).
  let hidden = [];
  try {
    hidden = await hiddenOriginPages(deps.store, auth.user);
    const response = await work(deps, { request, context, user: auth.user });
    // A success also names each sending record as it is called today.
    return await answerForCaller(deps.store, response, hidden);
  } catch (error) {
    return stripHiddenOrigins(answerFor(error, context, what), hidden);
  }
};

/** A route that changes an existing draft: route() plus loadForWrite. */
const writeRoute = (deps, what, work) =>
  route(deps, what, async (d, args) =>
    work(d, { ...args, ...(await loadForWrite(d, args.request)) }),
  );

// ── the routes ─────────────────────────────────────────────────────────────

/** GET cms/drafts */
async function listDrafts(deps) {
  const rows = await deps.store.queryDocs("content", LIST_QUERY, [
    { name: "@drafting", value: DRAFTS_STAGE_STATUS },
  ]);
  const drafts = rows
    .map((row) => withLinks(deps, toDraftSummary(row)))
    .sort((a, b) =>
      String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")),
    );
  return json(200, { ok: true, drafts, limit: MAX_LISTED_DRAFTS });
}

/** GET cms/drafts/{id} */
async function getDraft(deps, { request, user }) {
  const doc = await readDraft(deps, readId(request));
  return json(200, { ok: true, draft: withLinks(deps, toDraftView(doc, user)) });
}

/**
 * POST cms/drafts — { fields, originRef? }
 *
 * `originRef` is how another admin Page sends a piece into the Pipeline
 * (#1886, page-links/origin-ref.js): checked against the record it names and
 * stored once. A draft sent that way gets that Page's idea origin when the
 * caller names none, ahead of the factory's default, because it says more.
 */
async function createDraft(deps, { request, user }) {
  const body = await readBody(request);
  const draftFields = validateDraftFields(body.fields);
  const originRef = await resolveOriginRef(deps.store, body.originRef, { user });
  const fromPage = defaultIdeaOriginFor(originRef);
  const fields = await checkedTaxonomyWithDefault(
    fromPage ? { ...deps, defaultIdeaOrigin: fromPage } : deps,
    draftFields,
  );
  const doc = buildNewDraftDocument({
    id: deps.uuid(),
    fields,
    editor: editorOf(user),
    ...(deps.origin ? { origin: deps.origin } : {}),
    originRef,
    now: deps.now,
  });
  const created = (await deps.store.createDoc("content", doc)) || doc;
  await audit(deps, "content_draft_created", {
    user,
    request,
    contentId: doc.id,
    title: doc.Title,
  });
  return json(201, { ok: true, draft: withLinks(deps, toDraftView(created, user)) });
}

/** A draft already on the desk (or put forward from it) under this title, or null. */
async function draftWithTitle(deps, title) {
  const wanted = normalizeTitleForDedup(title);
  const rows = await deps.store.queryDocs("content", LIST_QUERY, [
    { name: "@drafting", value: DRAFTS_STAGE_STATUS },
  ]);
  return (
    rows.find(
      (row) =>
        normalizeTitleForDedup(String(row.Title || row.title || "")) === wanted,
    ) || null
  );
}

/** The answer for a file whose article is already here: 200, nothing written. */
const alreadyPresent = (row, title) =>
  json(200, {
    ok: true,
    outcome: "skipped",
    code: "ALREADY_IMPORTED",
    contentId: row.id,
    title,
    contentStatus: row.contentStatus || null,
    stage: stageOf(row),
  });

/**
 * POST cms/drafts/from-markdown — { markdown, origin: "vault" | "paste" }.
 *
 * The file is read by the docs/content import's own parser and checked by the
 * validator a typed draft goes through, then written create-only as a draft
 * (never Live, never public) under an id derived from its title. 201 created;
 * 200 skipped when the article is already here or already published; 400 for
 * a request or field the owner can correct; 413 too large (counted as the
 * body is read, so a missing or false Content-Length does not get past it); 422 for a file
 * that is not a draft (no front matter, no title, no body). The markdown is
 * never logged and never put in an audit row.
 */
async function createFromMarkdown(deps, { request, user }) {
  // A caller whose origin is fixed (the Agent Content API) cannot name
  // another: with `origin` set, the body's `origin` is not read at all.
  const { markdown, draftOrigin } = readMarkdownRequest(
    await readBodyWithin(request, MAX_REQUEST_BYTES),
    { origin: deps.origin },
  );
  refuseIf(isMarkdownTooLarge(markdown) && TOO_LARGE);

  const parsed = parseMarkdownDraft(markdown);
  refuseIf(
    !parsed.ok && { status: 422, code: parsed.code, error: parsed.error },
  );
  const fields = await checkedTaxonomyWithDefault(
    deps,
    validateDraftFields(parsed.fields),
  );

  const id = markdownDraftContentId(fields.title);
  refuseIf(
    !id && {
      status: 422,
      code: "NO_TITLE",
      error: "The title has no letters or digits to tell it apart by.",
    },
  );
  const auditArgs = (outcome, extra = {}) => ({
    user,
    request,
    contentId: id,
    title: fields.title,
    details: { origin: draftOrigin, outcome, ...extra },
  });

  const live = await publishedWithTitle(deps.store, fields.title);
  if (live) {
    await audit(
      deps,
      "content_draft_from_markdown",
      auditArgs("skipped", { code: "PUBLISHED_ELSEWHERE" }),
    );
    return json(200, {
      ok: true,
      outcome: "skipped",
      code: "PUBLISHED_ELSEWHERE",
      title: fields.title,
      existingId: live.id,
      error: `An article titled "${fields.title}" is already published (${live.id}).`,
    });
  }

  const existing = await draftWithTitle(deps, fields.title);
  if (existing) {
    await audit(
      deps,
      "content_draft_from_markdown",
      auditArgs("skipped", { code: "ALREADY_IMPORTED" }),
    );
    return alreadyPresent(existing, fields.title);
  }

  const doc = buildNewDraftDocument({
    id,
    fields,
    editor: editorOf(user),
    origin: draftOrigin,
    now: deps.now,
  });
  const created = await deps.store.createDoc("content", doc).then(
    (stored) => stored || doc,
    (error) => {
      if (isAlreadyExists(error)) return null;
      throw error;
    },
  );
  if (!created) {
    // Another upload of the same article finished first (a double click).
    await audit(
      deps,
      "content_draft_from_markdown",
      auditArgs("skipped", { code: "ALREADY_IMPORTED" }),
    );
    return alreadyPresent(
      (await deps.store.readDoc("content", id, id).catch(() => null)) || {
        id,
        contentStatus: DRAFTS_STAGE_STATUS,
      },
      fields.title,
    );
  }
  await audit(deps, "content_draft_from_markdown", auditArgs("created"));
  return json(201, {
    ok: true,
    outcome: "created",
    contentId: id,
    title: fields.title,
    warnings: parsed.warnings,
    draft: withLinks(deps, toDraftSummary(created)),
  });
}

/** PUT cms/drafts/{id} — { fields, etag } */
async function saveDraft(deps, { request, user, id, body, etag, current }) {
  const fields = await checkedTaxonomy(
    deps,
    validateDraftFields(body.fields),
    current,
  );
  refuseIf(saveRefusal(current));
  const update = buildDraftUpdate(fields, {
    current,
    editor: editorOf(user),
    now: deps.now,
  });
  const written = await patchUnderEtag(deps, id, update, etag);
  await audit(deps, "content_draft_saved", {
    user,
    request,
    contentId: id,
    title: fields.title,
    details: { updatedFields: Object.keys(update) },
  });
  return json(200, { ok: true, draft: withLinks(deps, toDraftView(written, user)) });
}

/**
 * DELETE cms/drafts/{id} — { etag }. A draft, or an article from Drafts that
 * is still In Review (the same document, so both go). Anything live or past
 * review is refused and untouched.
 */
async function deleteDraft(
  deps,
  { request, context, user, id, etag, current },
) {
  refuseIf(deleteRefusal(current));
  await deleteUnderEtag(deps, id, etag);
  await countersAfterDelete(deps, id, context);
  const stage = stageOf(current);
  await audit(deps, "content_draft_deleted", {
    user,
    request,
    contentId: id,
    title: current.Title || current.title || "",
    details: {
      stage,
      contentStatus: current.contentStatus || null,
      repoPath: current.repoPath || null,
    },
  });
  return json(200, { ok: true, deleted: id, stage });
}

/** Refuse a title a published article already carries (other than this one). */
async function refuseIfPublishedElsewhere(deps, id, title) {
  const live = await publishedWithTitle(deps.store, title, id);
  refuseIf(
    live && {
      status: 409,
      code: "PUBLISHED_ELSEWHERE",
      error: `An article titled "${title}" is already published (${live?.id}). Retitle the draft, or delete it if it is that article.`,
    },
    { existingId: live?.id },
  );
}

/** POST cms/drafts/{id}/send-to-review — { etag } */
async function sendToReview(deps, { request, user, id, etag, current }) {
  refuseIf(sendToReviewRefusal(current));
  await refuseIfPublishedElsewhere(
    deps,
    id,
    String(current.Title || current.title || "").trim(),
  );
  const patch = buildSendToReviewPatch(current, {
    editor: editorOf(user),
    now: deps.now,
  });
  const written = await patchUnderEtag(deps, id, patch, etag);
  await auditTransition(deps, {
    user,
    request,
    doc: current,
    from: DRAFTS_STAGE_STATUS,
    to: REVIEW_STATUS,
  });
  return json(200, {
    ok: true,
    draft: withLinks(deps, toDraftView(written, user)),
    reviewPath: `/admin/review-queue/${encodeURIComponent(id)}`,
  });
}

/** POST cms/drafts/{id}/back-to-drafts — { etag } */
async function backToDrafts(deps, { request, user, id, etag, current }) {
  refuseIf(backToDraftsRefusal(current));
  const patch = buildBackToDraftsPatch({
    editor: editorOf(user),
    now: deps.now,
  });
  const written = await patchUnderEtag(deps, id, patch, etag);
  await auditTransition(deps, {
    user,
    request,
    doc: current,
    from: REVIEW_STATUS,
    to: DRAFTS_STAGE_STATUS,
  });
  return json(200, { ok: true, draft: withLinks(deps, toDraftView(written, user)) });
}

/**
 * POST cms/drafts/{id}/writer — { etag, action, request? } (drafts-writer.js).
 * The audit row says what was asked in counts, never the words.
 */
async function writerAction(deps, { request, user, id, body, etag, current }) {
  const { refusal, patch, details } = planWriterAction({
    current,
    body,
    user,
    editor: editorOf(user),
    env: deps.env,
    now: deps.now,
  });
  refuseIf(refusal);
  const written = await patchUnderEtag(deps, id, patch, etag);
  await audit(deps, "content_draft_writer", {
    user,
    request,
    contentId: id,
    title: current.Title || current.title || "",
    details: { action: body.action, ...details },
  });
  return json(200, { ok: true, draft: withLinks(deps, toDraftView(written, user)) });
}

/** POST cms/drafts/suggest — { field, title, subtitle, body, avoid? } (drafts-suggest.js). */
async function suggest(deps, { request }) {
  const { refusal, field, options } = await suggestLines(deps, await readBody(request));
  refuseIf(refusal);
  return json(200, { ok: true, field, options });
}

/** Handler name → what a failure says it was doing, whether it writes an existing draft, the work. */
const ROUTES = Object.freeze({
  list: ["list drafts", route, listDrafts],
  get: ["read the draft", route, getDraft],
  create: ["create the draft", route, createDraft],
  createFromMarkdown: [
    "create the draft from the markdown file",
    route,
    createFromMarkdown,
  ],
  update: ["save the draft", writeRoute, saveDraft],
  remove: ["delete the draft", writeRoute, deleteDraft],
  sendToReview: ["send the draft to review", writeRoute, sendToReview],
  backToDrafts: ["move the article back to Drafts", writeRoute, backToDrafts],
  writer: ["update the AI writer", writeRoute, writerAction],
  suggest: ["suggest a line", route, suggest],
});

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ queryDocs: Function, readDoc: Function, createDoc: Function, patchDoc: Function,
 *   deleteDocIfMatch: Function, upsertDoc: Function }} deps.store
 *   `createDoc` is create-only (409 when the id exists); `upsertDoc` writes audit rows only.
 * @param {(contentId: string) => Promise<unknown>} [deps.onContentDeleted] dashboard counters
 * @param {{ generateJsonResponse: Function }} [deps.ai] the AI router, for `suggest` only
 * @param {{ loadForgePrompts: Function, loadForgeProfile: Function }} [deps.config] the owner's voice, for `suggest` only
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.uuid]
 * @param {{ error?: Function }} [deps.log]
 * @param {string|null} [deps.origin] a fixed `draftOrigin` for every draft created here
 *   (DRAFT_ORIGINS.agent for the Agent Content API, ADR 0037); null keeps the page's
 *   behaviour: `drafts` for a typed draft, the body's `origin` for a markdown file
 * @param {string|null} [deps.defaultIdeaOrigin] the ideaOrigin a new draft gets when the
 *   caller names none; null keeps buildNewDraftDocument's `manual`
 * @param {string} [deps.authMethod] what the transition audit rows record as the credential:
 *   the admin page's Entra token by default, `agent_key` for the Agent Content API
 * @returns {Record<keyof typeof ROUTES, (request: object, context: object) => Promise<object>>}
 */
/** The public site every link points at; the admin SPA and the preview page live there. */
const SITE_ORIGIN = "https://hybridcloudworks.com";

/**
 * The secret the preview links are signed with, read at answer time so a
 * secret seeded after start-up is picked up. An unresolved Key Vault
 * reference reads as unset, as ai/router.js readKey treats it.
 */
function previewSecretOf(env) {
  const raw = env?.PREVIEW_SIGNING_SECRET;
  if (typeof raw !== "string") return "";
  const value = raw.replace(/^\uFEFF/, "").trim();
  return !value || value.startsWith("@Microsoft.KeyVault(") ? "" : value;
}

/**
 * The two links every draft answer carries (owner request 2026-11-01):
 *
 *   editUrl     the Drafts page with this draft open (`?draft=<id>`), where
 *               the owner or an admin edits it;
 *   previewUrl  the public preview page with a signed, expiring token
 *               (public-preview.js: 72 h, bound to this id), or null while
 *               PREVIEW_SIGNING_SECRET is not seeded, and null for a status
 *               the preview route would refuse anyway (a Drafts-origin
 *               article that has been published is still listed here, and
 *               its live page is the place to read it).
 *
 * Minted per answer, so a list of fifty drafts is fifty fresh links; an old
 * answer's link simply expires. Nothing is stored.
 */
export function draftLinks(doc, deps) {
  if (!doc?.id) return { editUrl: null, previewUrl: null };
  const previewable = PREVIEWABLE_STATUSES.has(normalizeCurrentStatusForBlogOnly(doc.contentStatus));
  const path = previewable
    ? previewPathFor(previewSecretOf(deps.env), doc.id, { now: () => deps.now().getTime() })
    : "";
  return {
    editUrl: `${SITE_ORIGIN}/admin/drafts?draft=${encodeURIComponent(doc.id)}`,
    previewUrl: path ? `${SITE_ORIGIN}${path}` : null,
  };
}

/** A draft summary or view with its links. */
const withLinks = (deps, draft) => ({ ...draft, ...draftLinks(draft, deps) });

export function createDraftsHandlers({
  guard,
  store,
  onContentDeleted = null,
  ai = null,
  config = null,
  now = () => new Date(),
  uuid = randomUUID,
  log = {},
  origin = null,
  defaultIdeaOrigin = null,
  authMethod = "entra_bearer_token",
  env = process.env,
}) {
  const deps = {
    guard,
    store,
    onContentDeleted,
    ai,
    config,
    now,
    uuid,
    log,
    origin,
    defaultIdeaOrigin,
    authMethod,
    env,
  };
  return Object.fromEntries(
    Object.entries(ROUTES).map(([name, [what, wrap, work]]) => [
      name,
      wrap(deps, what, work),
    ]),
  );
}
