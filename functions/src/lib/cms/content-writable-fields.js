/**
 * content-writable-fields.js: the fields a request may write on a content
 * document, per route. The one list; nothing else names them.
 *
 * WHY. The two older content routes, POST createContentItem
 * (content-create.js) and POST/PATCH updateContentItem (content-update.js),
 * refuse a list of protected names (FORBIDDEN_CONTENT_UPDATE_KEYS in
 * content-update-validation.js) and store every other field after a size
 * check. A list of refused names fails open: a new sensitive field can be
 * written until someone remembers to protect it. A list of allowed names
 * fails closed. This file is that list.
 *
 * IT REFUSES NOTHING TODAY. content-field-list.js reads this list in
 * report-only mode: a write naming a field that is not here still succeeds,
 * and once it has succeeded the fact is recorded. See docs/standards/content-writable-fields.md
 * for what is recorded and how the list is later enforced.
 *
 * WHAT IS HERE, AND WHY NOT MORE. Each group names its evidence: a screen
 * that sends the field, server code that reads it from the request, or a
 * schema that defines it. A field with no evidence is left out on purpose,
 * so the report shows whether anything still sends it. The other routes that
 * write a content document take named fields already and are not listed:
 * the Drafts routes (drafts.js DRAFT_FIELDS), POST cms/interviews
 * (interviews/admin.js CREATE_FIELDS) and the draft written from a recording
 * (content/draft-from-recording.js, built on the server).
 *
 * ONE LIST PER ROUTE, NOT PER TYPE. A create does not know the stored type
 * until it has normalised it and a save not until it has read the document,
 * so the first list is by route. Narrowing it by type is a later step.
 *
 * WHAT A CREATE LEAVES ALONE IS DECIDED ELSEWHERE. The fields a create
 * drops are the save's protected names, worked out in content-create-fields.js
 * (CREATE_SERVER_FIELDS). This file reads that list and does not type the
 * names again, so the two cannot disagree.
 *
 * This file imports only lists, so a test can read it without a store.
 */
import { CREATE_SERVER_FIELDS } from "./content-create-fields.js";
import { INTERVIEW_UPDATE_FIELDS } from "./content-typed-updates.js";
import { PIECE_ADDRESS_FIELDS } from "./content-update-validation.js";

/** The two routes that take free-form fields from a request. */
export const FIELD_LIST_ROUTES = Object.freeze(["create", "update"]);

const group = (id, routes, reason, fields) =>
  Object.freeze({
    id,
    routes: Object.freeze(routes),
    reason,
    fields: Object.freeze(fields),
  });

const BOTH = ["create", "update"];

/**
 * Every writable field, grouped by what it is. `routes` says which route may
 * write the group; `reason` says where the evidence is.
 */
export const WRITABLE_FIELD_GROUPS = Object.freeze([
  group(
    "text",
    BOTH,
    "Title and summary in both spellings: the create payload (submit-urls/persistStage.js) and both review boards send them, and the save writes each as a pair.",
    ["title", "Title", "summary", "Summary"],
  ),
  group(
    "classification",
    BOTH,
    "What the piece is and where it is filed: the create payload, the review header (kind, idea origin), the blog review sidebar (provider, key topics, address topic) and the tag normaliser.",
    [
      "kind",
      "ideaOrigin",
      "topic",
      "keyTopics",
      "tags",
      "Tags",
      "cloudProvider",
      "Cloud Provider",
      "publishTarget",
    ],
  ),
  group(
    "relations",
    BOTH,
    "What the piece covers: a list of references to records other Pages hold (relation-rules.js). The shared relations field on the review page saves it; a save and a create each clean it and check who may name which source (relations-save.js).",
    ["relations"],
  ),
  group(
    "body",
    BOTH,
    "The four names a body is stored under (content-quality.js normalizeContentBodyFields); the create payload sends three, and the save's version row reads blogDraft and content.",
    ["Content", "content", "postContent", "blogDraft"],
  ),
  group(
    "framework-prompts",
    BOTH,
    "A framework's sources and prompts: the create payload sends them for a framework and the Framework review board saves them.",
    [
      "frameworkSourceUrls",
      "frameworkKnowledgePrompt",
      "frameworkDiagramPrompt",
      "frameworkImagePrompt",
    ],
  ),
  group(
    "create-source",
    ["create"],
    "Where a new piece came from: the create payload sends these, and the duplicate check reads canonicalUrl.",
    ["url", "sourceUrl", "canonicalUrl", "CD Url", "kbArticleUrls", "source"],
  ),
  group(
    "create-state",
    ["create"],
    "The state a new piece starts in. The create payload sends each; the route asks for the publisher role before it accepts a live or published one (createsPublicContent), and it overwrites storageCollection itself.",
    [
      "contentStatus",
      "Status",
      "Live",
      "approvedForBlog",
      "inspectTrigger",
      "storageCollection",
      "type",
    ],
  ),
  group(
    "create-dates",
    ["create"],
    "When the source was published: the create payload sends 'Published At', and the duplicate check reads all three.",
    ["Published At", "publishedAt", "publishedDate"],
  ),
  group(
    "create-landing",
    ["create"],
    "The landing zone a blog provider implies (persistStage.js providerFields).",
    ["landingProvider", "targetLandingZone"],
  ),
  group(
    "create-images",
    ["create"],
    "The images and image prompts picked on the create screen (persistStage.js imageFields).",
    [
      "heroImageUrl",
      "contentImageUrl",
      "altCoverImage",
      "secondaryImageUrls",
      "aiImageUrls",
      "imagePromptSeed",
      "imagePromptDetails",
      "summaryPrompt",
      "detailsPrompt",
    ],
  ),
  group(
    "create-framework",
    ["create"],
    "The framework seeds the create screen sends beside the shared prompts (persistStage.js frameworkFields).",
    ["officialSources", "frameworkConceptSeeds"],
  ),
  group(
    "create-origin",
    ["create"],
    "Which admin Page sent the piece. Never stored as sent: page-links/origin-ref.js checks it against the record it names.",
    ["originRef"],
  ),
  group(
    "review-shared",
    BOTH,
    "Fields both the Blueprint and the Framework review board save (ArchitectureReviewBoard.jsx, FrameworkReviewBoard.jsx). A create may carry them too: the quality gate reads a typed piece's own fields when it is created at a reviewed status (publish-contracts.js).",
    ["category", "complexity", "overviewHtml", "terraformCode"],
  ),
  group(
    "review-blueprint",
    BOTH,
    "The Blueprint review board's own fields (ArchitectureReviewBoard.jsx initialBlueprintForm); on a create for the same reason as the shared review fields.",
    [
      "promise",
      "diagramUrl",
      "diagramXml",
      "hotspots",
      "howItWorks",
      "keyServices",
      "practices",
      "outcome",
      "whenNotToUse",
      "finopsCostTraps",
      "landingZonePreset",
      "interactiveLabId",
      "technicalSpecs",
      "costAnalysis",
      "deploymentSteps",
    ],
  ),
  group(
    "review-framework",
    BOTH,
    "The Framework review board's own fields (FrameworkReviewBoard.jsx initialFrameworkForm); on a create for the same reason as the shared review fields.",
    [
      "featured",
      "docLink",
      "commandExample",
      "keyPillars",
      "frameworkConcepts",
      "patterns",
      "architectureRecommendation",
      "maturityScores",
      "structure",
    ],
  ),
  group(
    "interview",
    ["update"],
    "An interview's details and its questions and answers, checked against the interview schema on a save (content-typed-updates.js INTERVIEW_UPDATE_FIELDS).",
    [...INTERVIEW_UPDATE_FIELDS],
  ),
]);

/**
 * Fields a create may name that are never stored as sent, so they are not
 * counted as outside the list: the route drops them, refuses them, or writes
 * its own value over them. content-writable-fields.test.js holds the whole
 * list to a written-out copy, so a change to it is seen.
 */
export const CREATE_HANDLED_FIELDS = Object.freeze([
  // Dropped: the fields the server sets itself, the same ones a save refuses
  // (content-create-fields.js). The answer names the ones it left out.
  ...CREATE_SERVER_FIELDS,
  // Dropped by the create route before the write path is reached.
  "sourceRecordingId",
  // Dropped: an interview's private blocks (POST cms/interviews writes them).
  "consent",
  "provenance",
  "interview",
  "transcription",
  // Refused before the list is read (addressFieldNamedIn).
  ...PIECE_ADDRESS_FIELDS,
  // Written by the route itself, over whatever was sent.
  "id",
  "createdBy",
  "Created At",
  "updatedAt",
  "contentQuality",
  "imageReadiness",
  "imageQuality",
  "imageLineage",
]);

/**
 * Fields with a reason to think something may send them, but no evidence
 * that anything does. They are outside the list on the route named, so the
 * report answers the question; the owner decides after reading it.
 */
export const UNDECIDED_FIELDS = Object.freeze([
  {
    field: "contentType",
    route: "update",
    why: "The save's type check reads it (content-typed-updates.js), but no screen sends it.",
  },
  {
    field: "body",
    route: "update",
    why: "A draft's body (drafts.js DRAFT_FIELDS). The Drafts routes save it; it is not known whether a save through this route ever names it.",
  },
  {
    field: "track",
    route: "update",
    why: "A draft field, as above.",
  },
  {
    field: "part",
    route: "update",
    why: "A draft field, as above.",
  },
  {
    field: "reading",
    route: "update",
    why: "A draft field, as above.",
  },
]);

const fieldsOfRoute = (route) =>
  WRITABLE_FIELD_GROUPS.filter((entry) => entry.routes.includes(route)).flatMap(
    (entry) => entry.fields,
  );

const WRITABLE_BY_ROUTE = new Map(
  FIELD_LIST_ROUTES.map((route) => [route, new Set(fieldsOfRoute(route))]),
);

const HANDLED_BY_ROUTE = new Map([
  ["create", new Set(CREATE_HANDLED_FIELDS)],
  ["update", new Set()],
]);

/**
 * The fields a route may write.
 *
 * @param {string} route - "create" or "update"
 * @returns {Set<string>} empty for a route this file does not know
 */
export function writableFieldsFor(route) {
  return WRITABLE_BY_ROUTE.get(route) || new Set();
}

/** Whether the route drops or overwrites the field, so it is never stored as sent. */
export function isHandledField(route, field) {
  return Boolean(HANDLED_BY_ROUTE.get(route)?.has(field));
}

/**
 * Every field name this file knows, on any route and in any list. A name
 * here is one written in the code, so a log line may carry it; any other
 * name was chosen by the caller.
 */
export const KNOWN_FIELD_NAMES = new Set([
  ...WRITABLE_FIELD_GROUPS.flatMap((entry) => entry.fields),
  ...CREATE_HANDLED_FIELDS,
  ...UNDECIDED_FIELDS.map((entry) => entry.field),
]);
