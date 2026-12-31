/**
 * Update-payload validation for updateContentItem — pure, no I/O.
 *
 * Ported verbatim from Site-Main cms-functions.js (:767-1040): the assertion
 * helpers, the protected-field denylist, the per-field-type normalizers, and
 * validateAndNormalizeUpdateContentItemUpdates itself. This layer is the only
 * thing standing between an authenticated editor's arbitrary JSON and the
 * content document, so its rules are carried exactly:
 *
 *   - Workflow state (contentStatus, Live, approvedForNews, review*) and
 *     backend-owned identity/timestamps are FORBIDDEN — the transition
 *     handler is the state machine's single writer.
 *   - slug/Slug are FORBIDDEN too, added here rather than ported: the site
 *     URL's single writer is POST cms/content/slug (#400). See the note on
 *     the denylist itself for what this route did with a slug before that.
 *   - Field-name and payload-size ceilings (80 fields, 120-char names,
 *     12k/120k string caps, 500-item arrays, 120k JSON payloads).
 *   - Dual-casing fields (title/Title, summary/Summary, tags/Tags,
 *     cloudProvider/'Cloud Provider') are always written as a pair so the
 *     legacy readers and the new readers never diverge.
 *
 * One serialization note rather than adaptation: date-like fields normalize to
 * Date instances exactly as the source did; Cosmos JSON-serializes a Date to
 * its ISO string on write, which is the same shape the migration writes.
 */
import {
  ContentValidationError,
  assertStringLength,
  assertOptionalDateString,
  isPlainObject,
  assertOptionalHttpUrl,
  assertStringArray,
  assertJsonSize,
} from "./content-field-checks.js";
import { PROVIDER_ALIASES } from "../public-reads.js";
import { normalizePublishTarget } from "./publish-targets.js";
import { ARTICLE_TOPICS, isArticleTopic } from "./article-topics.js";
import { MAX_KEY_TOPICS, MAX_KEY_TOPIC_LENGTH } from "./key-topics.js";
import { ADDRESS_FIELDS } from "./piece-address.js";
import { checkRelations } from "./relation-rules.js";

// The field checks every validator here uses are in content-field-checks.js,
// re-exported so callers keep importing them from this file.
export {
  ContentValidationError,
  assertStringLength,
  assertOptionalDateString,
  isPlainObject,
  assertOptionalHttpUrl,
  assertStringArray,
  assertJsonSize,
} from "./content-field-checks.js";

/**
 * The value the CMS stores in `Cloud Provider` for each provider the site
 * routes: the route key with its first letter capitalised ('Aws', 'Gcp',
 * 'Finops', 'Vmware', 'Docker').
 *
 * Derived from PROVIDER_ALIASES in public-reads.js, the server's provider
 * registry, whose keys public-section-counts.test.js holds to VALID_PROVIDERS.
 * A provider added there is publishable here with no second edit. Until this
 * was derived, the list was hand-kept and stopped at FinOps, so a Docker,
 * VMware or Ansible article normalised to '' and could be neither filed nor
 * published, although each has had a /<provider>/blog/<slug> route.
 */
export const STORED_PROVIDER_VALUES = Object.freeze(
  Object.fromEntries(
    Object.keys(PROVIDER_ALIASES).map((key) => [
      key,
      key.charAt(0).toUpperCase() + key.slice(1),
    ]),
  ),
);

const squashProvider = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** Every spelling the registry lists ('Google Cloud', 'GitHub', ...), squashed -> its key. */
const PROVIDER_BY_SPELLING = new Map(
  Object.entries(PROVIDER_ALIASES).flatMap(([key, labels]) => [
    [key, key],
    ...labels.map((label) => [squashProvider(label), key]),
  ]),
);

/**
 * A provider spelling -> the canonical value the CMS stores in
 * `Cloud Provider`, or '' for one it cannot publish under. publish.js
 * lower-cases the result into the URL, so 'Docker' lands at
 * /docker/blog/<slug> and 'Vmware' at /vmware/blog/<slug>.
 */
export function normalizeProviderName(value) {
  const key = PROVIDER_BY_SPELLING.get(squashProvider(value));
  return key ? STORED_PROVIDER_VALUES[key] : "";
}

/**
 * The fields that hold where a live piece is: the four the address rule
 * trusts (cms/piece-address.js ADDRESS_FIELDS) and the curated path. Only
 * the publish step and the Slug control write them (#1993).
 */
export const PIECE_ADDRESS_FIELDS = Object.freeze([
  ...ADDRESS_FIELDS,
  "curatedSubpagePath",
]);

/**
 * The fields that say when a piece is published by the timer, and that it has
 * been taken down. The schedule routes (content-workflow/schedule.js) and the
 * publish timer (scheduled-publish.js) write the first two; the delete and
 * archive routes and the clean-up timer write the last two. Each patches the
 * document directly, so a save or a create never needs to carry one.
 */
export const SCHEDULE_AND_DELETE_FIELDS = Object.freeze([
  "scheduledPublishDate",
  "scheduledPublishCompletedAt",
  "softDeletedAt",
  "softDeleteExpiresAt",
]);

/**
 * The stamps the reject, archive and delete steps leave on a piece. The
 * server sets each itself: the status transition (content-status.js,
 * content-status-transition.js) writes when a piece was rejected and
 * archived, the delete route (content-workflow.js) writes who asked for a
 * delete and why, and the clean-up timers write why a piece was marked.
 * Each patches the document directly, so a save or a create never carries one.
 */
export const REJECT_ARCHIVE_AND_DELETE_STAMPS = Object.freeze([
  "rejectedAt",
  "archivedAt",
  "deletionRequestedBy",
  "deletionReason",
  "softDeletedReason",
]);

/**
 * The fields the publish step, the forge and the caption job leave on a
 * piece. The server sets each itself: the publish step asks for the social
 * caption (cms/publish-pipeline.js), the caption job records that it was
 * written (triggers/social-caption-trigger.js, agentic/task-kinds.js), and
 * the forge writes its grade, its record and its ready notice
 * (content/forge-store.js). Each patches the document directly, so a save or
 * a create never carries one.
 */
export const PUBLISH_AND_FORGE_JOB_FIELDS = Object.freeze([
  "socialCaptionTrigger",
  "socialCaptionGeneratedAt",
  "forgeReadyNotifyTrigger",
  "forgeGrade",
  "forgeMeta",
]);

export const FORBIDDEN_CONTENT_UPDATE_KEYS = new Set([
  // Workflow/state machine is authoritative via transition handlers.
  "contentStatus",
  "Status",
  "Live",

  "approvedForNews",
  "reviewedAt",
  "reviewedBy",
  "reviewNotes",
  "publishedToBlogs",
  "publishedBlogId",
  "movedToBlogsAt",
  // Timestamps/identity are backend-owned.
  "createdAt",
  "createdBy",
  "updatedAt",
  "updatedBy",
  "publishedAt",
  "Published At",
  // When a piece is published is set by the schedule routes, which ask for
  // the publisher role (content-workflow/schedule.js); that a piece is taken
  // down is set by the delete and archive routes. A save sets neither.
  ...SCHEDULE_AND_DELETE_FIELDS,
  // The server sets these itself, in the reject, archive and delete steps.
  ...REJECT_ARCHIVE_AND_DELETE_STAMPS,
  // The server sets these itself, in the publish step, the forge and the
  // caption job.
  ...PUBLISH_AND_FORGE_JOB_FIELDS,
  // The site URL has ONE writer, POST cms/content/slug (../cms/set-slug.js).
  // Added 2026-09-07 with that route (#400) after establishing what this file
  // did with a slug before it: nothing. `slug` matches no normalizer above, so
  // it fell through to normalizeGenericField and was stored EXACTLY as sent —
  // '  Hello World!!  ' kept its spaces, its capitals and its punctuation —
  // and no caller here probes whether another document already holds the
  // value. Three articles sharing one URL is what that costs, so an editor
  // reaching this route can no longer assign one: the dedicated route
  // slugifies and probes `c.slug OR c.Slug` before it writes, and republishes
  // so the URLs follow. The publish pipeline patches slug/Slug directly and is
  // unaffected — it never passes through this validator.
  "slug",
  "Slug",
  // The piece's address has the same two writers as the slug (#1993): the
  // publish step (publish-pipeline.js urlFields, publish-slugs.js) and the
  // Slug control, POST cms/content/slug (set-slug.js). Both patch the
  // document directly and never pass through this validator. Since #1976 one
  // rule reads these fields for every screen that shows or posts a live
  // piece's address (cms/piece-address.js, `slugPageUrl` first), so the
  // server sets these itself. What this holds is
  // the stored address fields only: a piece with none stored still has an
  // address worked out from its provider, section and slug, and a save that
  // changes the provider still moves that one, by design.
  ...PIECE_ADDRESS_FIELDS,
  // The addresses a live piece used to have (former-addresses.js, ADR 0063).
  // The site is built with a redirect from each, so the server sets them
  // itself, in the write that moves the piece.
  "formerAddresses",
  // Where the piece came from (page-links/origin-ref.js, #1886) is written
  // once, checked against the record it names, when the draft is created.
  // A later save cannot move a piece to another program or invent a Page.
  "originRef",
  // The Deep review (ADR 0051, content/deep-review/model.js) has one writer,
  // the deep-review job, which patches the document directly. The server
  // sets it itself.
  "deepReview",
  // The draft writer's record (content/draft-writer/model.js) has two writers,
  // the Drafts page's writer route and its job. The server sets it itself.
  "draftWriter",
  // The article's audio (ADR 0056, article-audio/model.js): its job and its
  // routes write both. The server sets them itself.
  "articleAudio",
  "listenAudio",
  // The recording an AI draft was written from (content/draft-from-recording.js)
  // is written once, at the create, by the server itself. An agent key never
  // sees it (#2096, page-links/origin-pages.js `hiddenFields`).
  "sourceRecordingId",
  // An interview's private blocks (ADR 0040, D9 and D10) have one writer
  // each on the server: the consent record is written by POST cms/interviews
  // from the token, the recording's provenance by the upload and fetch
  // routes, the stage and the transcription state by the jobs. None of them
  // passes through this validator (they patch the document directly): the
  // server sets these itself. Added with slice C of #1565.
  "consent",
  "provenance",
  "interview",
  "transcription",
  // What a document IS has no writer on this route either: no admin page
  // sends `type` through updateContentItem (the review boards, the editor
  // and the taxonomy editor each send their own fields), and the server sets
  // it itself when the piece is created. The publish target, which pages do
  // send, is checked in validateTypedUpdates.
  "type",
]);

// Per-field-type normalizers used by validateAndNormalizeUpdateContentItemUpdates.
// KNOWN_FIELD_NORMALIZERS below pairs each field test with what it writes;
// the first whose test holds consumes the entry, and none holding falls
// through to the generic normalizer.

/** `url`, `sourceUrl`, `diagramUrl`, any `…Url`/`…URL`, and `docLink`. */
function isUrlField(field) {
  return /Url$/i.test(field) || field === "docLink";
}

function isDateLikeField(field) {
  return /At$/.test(field) || /Date$/.test(field) || field === "publishedDate";
}

/** A date-like field with a value the date normalizer can take; any other value falls through. */
function isDateLikeEntry(field, value) {
  return (
    isDateLikeField(field) &&
    (typeof value === "string" || value instanceof Date)
  );
}

/**
 * The dual-casing text fields, either spelling -> the pair that is always
 * written together and the length the pair shares. A Map, so a field named
 * like an Object prototype member cannot read as a pair.
 */
const PAIRED_TEXT_FIELDS = new Map([
  ["title", { keys: ["title", "Title"], maxLength: 240 }],
  ["Title", { keys: ["title", "Title"], maxLength: 240 }],
  ["summary", { keys: ["summary", "Summary"], maxLength: 10_000 }],
  ["Summary", { keys: ["summary", "Summary"], maxLength: 10_000 }],
]);

function normalizeUrlField(normalized, field, value) {
  normalized[field] = assertOptionalHttpUrl(value, field, {
    allowEmpty: true,
  });
}

function normalizeDateLikeField(normalized, field, value) {
  normalized[field] =
    typeof value === "string" ? assertOptionalDateString(value, field) : value;
}

function normalizePairedTextField(normalized, field, value) {
  const pair = PAIRED_TEXT_FIELDS.get(field);
  const text = assertStringLength(value, pair.keys[0], pair.maxLength, {
    allowEmpty: true,
  }).trim();
  Object.assign(
    normalized,
    Object.fromEntries(pair.keys.map((key) => [key, text])),
  );
}

/**
 * `cloudProvider` as a stored provider value, written as a pair.
 *
 * @param {object} normalized - the updates being built
 * @param {string} _field - the field name (unused)
 * @param {unknown} value - the value sent
 * @throws {ContentValidationError}
 */
function normalizeCloudProviderField(normalized, _field, value) {
  const provider = normalizeProviderName(value);
  if (!provider) {
    throw new ContentValidationError(
      `cloudProvider must be one of: ${Object.values(STORED_PROVIDER_VALUES).join(", ")}`,
    );
  }
  normalized.cloudProvider = provider;
  normalized["Cloud Provider"] = provider;
}

function normalizePublishTargetField(normalized, _field, value) {
  normalized.publishTarget = normalizePublishTarget(value);
}

/** The id shape taxonomy.js enforces when the lists are saved. */
const TAXONOMY_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,39}$/;

/**
 * Shape only — a slug id, as taxonomy.js stores them. Membership in the
 * saved taxonomy is checked by the handler, which has the store and the
 * current record (content-update.js, ADR 0033 §4).
 */
function normalizeTaxonomyIdField(normalized, field, value) {
  const id = String(value || "")
    .trim()
    .toLowerCase();
  if (!TAXONOMY_ID_PATTERN.test(id)) {
    throw new ContentValidationError(
      `${field} must be a taxonomy id (2-40 lower-case letters, digits or hyphens)`,
    );
  }
  normalized[field] = id;
}

function normalizeTagsField(normalized, _field, value) {
  const tags =
    assertStringArray(value, "tags", { maxItems: 60, maxItemLength: 60 }) || [];
  const cleaned = tags.map((t) => String(t || "").trim()).filter(Boolean);
  normalized.tags = cleaned;
  normalized.Tags = cleaned;
}

function normalizeKeyTopicsField(normalized, _field, value) {
  const topics =
    assertStringArray(value, "keyTopics", {
      maxItems: MAX_KEY_TOPICS,
      maxItemLength: MAX_KEY_TOPIC_LENGTH,
    }) || [];
  normalized.keyTopics = topics
    .map((t) => String(t || "").trim())
    .filter(Boolean);
}

/** The address topic (article-topics.js, #1628): a word from the list, or null to clear. */
function normalizeTopicField(normalized, _field, value) {
  if (value === null || value === "") {
    normalized.topic = null;
    return;
  }
  if (!isArticleTopic(value)) {
    throw new ContentValidationError(
      `topic must be one of: ${ARTICLE_TOPICS.join(", ")}`,
    );
  }
  normalized.topic = value;
}

function normalizeFrameworkSourceUrlsField(normalized, _field, value) {
  const urls =
    assertStringArray(value, "frameworkSourceUrls", {
      maxItems: 30,
      maxItemLength: 2048,
    }) || [];
  urls.forEach((u) => {
    if (u)
      assertOptionalHttpUrl(u, "frameworkSourceUrls", { allowEmpty: true });
  });
  normalized.frameworkSourceUrls = urls.filter(Boolean);
}

/**
 * What the piece covers (relation-rules.js): a list of references, each
 * `{ source, id }` and nothing else. Entries that are not well formed are
 * left out; a value that is not a list, or more references than a piece may
 * keep, is refused. Who may name which source is checked by the save itself
 * (relations-save.js), which knows the caller.
 */
function normalizeRelationsField(normalized, _field, value) {
  const checked = checkRelations(value);
  if (checked.error) throw new ContentValidationError(checked.error);
  normalized.relations = checked.value;
}

const isOneOf =
  (...names) =>
  (field) =>
    names.includes(field);

/**
 * [matches(field, value), normalize(normalized, field, value)], in the order
 * the fields are tried: the first match consumes the entry.
 */
const KNOWN_FIELD_NORMALIZERS = [
  [isUrlField, normalizeUrlField],
  [isDateLikeEntry, normalizeDateLikeField],
  [(field) => PAIRED_TEXT_FIELDS.has(field), normalizePairedTextField],
  [isOneOf("cloudProvider", "Cloud Provider"), normalizeCloudProviderField],
  [isOneOf("publishTarget"), normalizePublishTargetField],
  [isOneOf("kind", "ideaOrigin"), normalizeTaxonomyIdField],
  [isOneOf("tags", "Tags"), normalizeTagsField],
  [isOneOf("keyTopics"), normalizeKeyTopicsField],
  [isOneOf("topic"), normalizeTopicField],
  [isOneOf("frameworkSourceUrls"), normalizeFrameworkSourceUrlsField],
  [isOneOf("relations"), normalizeRelationsField],
];

/** True when a known-field normalizer consumed the entry. */
function tryNormalizeKnownField(normalized, field, value) {
  const match = KNOWN_FIELD_NORMALIZERS.find(([matches]) =>
    matches(field, value),
  );
  if (!match) return false;
  match[1](normalized, field, value);
  return true;
}

const MAX_STRING_DEFAULT = 12_000;
const MAX_STRING_LARGE = 120_000;

/**
 * `overviewHtml`, `terraformCode`, `blogDraft` and every other
 * `…Html`/`…Code`/`…Draft`, and `diagramXml`: a draw.io file with a dozen
 * icons is 18,000 to 45,000 characters.
 */
function isLargeStringField(field) {
  return /(Html|Code|Draft|^diagramXml)$/i.test(field);
}

/**
 * Any other field: a primitive, a bounded string, or bounded JSON.
 *
 * @param {object} normalized - the updates being built
 * @param {string} field - the field name
 * @param {unknown} value - the value sent
 * @throws {ContentValidationError}
 */
function normalizeGenericField(normalized, field, value) {
  if (typeof value === "boolean" || typeof value === "number") {
    normalized[field] = value;
    return;
  }
  if (typeof value === "string") {
    const max = isLargeStringField(field)
      ? MAX_STRING_LARGE
      : MAX_STRING_DEFAULT;
    normalized[field] = assertStringLength(value, field, max, {
      allowEmpty: true,
    });
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 500) {
      throw new ContentValidationError(`${field} exceeds 500 items`);
    }
    normalized[field] = assertJsonSize(value, field);
    return;
  }
  if (isPlainObject(value)) {
    normalized[field] = assertJsonSize(value, field);
    return;
  }
  throw new ContentValidationError(`Unsupported value type for ${field}`);
}

/**
 * An editor's updates object, validated and normalised field by field.
 *
 * @param {object} [updates] - the body's `updates`
 * @returns {object} the normalised updates
 * @throws {ContentValidationError} with a sentence naming the field (authored, #945)
 */
export function validateAndNormalizeUpdateContentItemUpdates(updates = {}) {
  if (!isPlainObject(updates)) {
    throw new ContentValidationError("updates must be an object");
  }
  const entries = Object.entries(updates);
  if (entries.length === 0) {
    throw new ContentValidationError("updates must include at least one field");
  }
  if (entries.length > 80) {
    throw new ContentValidationError("updates exceeds 80 fields");
  }

  const normalized = {};
  for (const [key, value] of entries) {
    const field = String(key || "").trim();
    if (!field) continue;
    normalizeEntry(normalized, field, value);
  }
  return normalized;
}

/** The sentence a save that names a protected field is refused with. */
/** Why an address field is refused, on a save and on a create alike (#1993). */
export const PIECE_ADDRESS_REASON =
  "A piece's address is set only when it is published or by the Slug control, not by a save.";

/** Why a schedule or delete field is refused, and where to go instead. */
export const SCHEDULE_AND_DELETE_REASON =
  "A piece is scheduled by the schedule route and taken down by the delete routes, not by a save.";

function protectedFieldMessage(field) {
  const base = `updates cannot modify protected field: ${field}`;
  if (PIECE_ADDRESS_FIELDS.includes(field)) {
    return `${base}. ${PIECE_ADDRESS_REASON}`;
  }
  return SCHEDULE_AND_DELETE_FIELDS.includes(field)
    ? `${base}. ${SCHEDULE_AND_DELETE_REASON}`
    : base;
}

/**
 * The first address field a new piece's data names, or null. A create may
 * not set one either (#1993): the publish step and the Slug control are the
 * only writers, so a piece cannot be created already holding an address.
 */
export function addressFieldNamedIn(data = {}) {
  return (
    PIECE_ADDRESS_FIELDS.find((field) => Object.hasOwn(data, field)) || null
  );
}

/**
 * One update entry onto `normalized`: the name checked against the length
 * ceiling and the denylist, an undefined value skipped, a null kept as a
 * deletion, then the known-field normalizers before the generic one.
 */
function normalizeEntry(normalized, field, value) {
  if (field.length > 120) {
    throw new ContentValidationError(
      `updates contains a field name that exceeds 120 characters`,
    );
  }
  // The recording id is refused in any capitals (review of #2103): the
  // agent-key clean-up drops it in any capitals, and no save may set it.
  if (
    FORBIDDEN_CONTENT_UPDATE_KEYS.has(field) ||
    field.toLowerCase() === "sourcerecordingid"
  ) {
    throw new ContentValidationError(protectedFieldMessage(field));
  }
  // patchDoc reads a dot as a path into an object, so "originRef.label" or
  // "slug.x" would rewrite part of a protected field that the whole-name
  // check above lets through (review of #1886). No caller sends a nested
  // field this way, so a dotted name is refused outright.
  if (field.includes(".")) {
    throw new ContentValidationError(
      "updates cannot name a nested field with a dot; send the whole field",
    );
  }
  if (value === undefined) return;
  if (value === null) {
    normalized[field] = null;
    return;
  }
  if (tryNormalizeKnownField(normalized, field, value)) return;
  normalizeGenericField(normalized, field, value);
}

// The interview fields' own check is in content-typed-updates.js.
export { INTERVIEW_UPDATE_FIELDS, validateTypedUpdates } from "./content-typed-updates.js";

/**
 * Blog-only-era shaping applied after validation (source :262): re-resolve the
 * publish target with the doc type as fallback, collapse legacy statuses, and
 * force the retired approvedForNews flag off.
 */
export function normalizeContentUpdatesForBlogOnly(updates = {}) {
  const normalized = { ...updates };

  if (Object.prototype.hasOwnProperty.call(normalized, "publishTarget")) {
    normalized.publishTarget = normalizePublishTarget(
      normalized.publishTarget,
      normalized.type || normalized.contentType,
    );
  }

  if (typeof normalized.contentStatus === "string") {
    normalized.contentStatus = normalizeStatusForBlogOnly(
      normalized.contentStatus,
    );
  }

  if (normalized.approvedForNews === true) {
    normalized.approvedForNews = false;
  }

  return normalized;
}

/**
 * Collapse the retired news-era statuses onto their blog equivalents.
 *
 * `approved_blog` and `published_blog` are the Firestore-era names the admin
 * pages kept sending after the port normalised the stored values to
 * `approved` and `published`. Until 2026-10-03 neither was mapped here, so
 * every Approve button — queue, review boards, editor — reached the
 * transition table with a status it does not know and got back 400
 * "Invalid transition" (ADR 0033 §1). The pages now send the canonical
 * names; the aliases stay so an old tab, the Telegram bot or a bookmarked
 * request keeps working.
 */
const STATUS_ALIASES = Object.freeze({
  published_news: "published",
  published_both: "published",
  published_blog: "published",
  approved_news: "approved",
  approved_blog: "approved",
});

export function normalizeStatusForBlogOnly(status) {
  return Object.hasOwn(STATUS_ALIASES, status)
    ? STATUS_ALIASES[status]
    : status;
}

export function normalizeCurrentStatusForBlogOnly(status) {
  return normalizeStatusForBlogOnly(status || "ingested");
}
