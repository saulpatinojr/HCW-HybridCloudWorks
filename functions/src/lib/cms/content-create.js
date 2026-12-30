/**
 * createContentItem — the write path for new content documents.
 *
 * Ported from Site-Main cms-functions.js createContentItem (:3047-3140),
 * composing the already-ported pieces in source order: normalize type and
 * publish target → shape body fields → four-stage dedup (409) → editorial
 * critique unless the caller opts out → content-quality gate on elevated
 * statuses (422, unless forceQualityBypass) → write the document.
 *
 * Adaptations, each deliberate:
 *   - Firestore `.add()` minted the document id; Cosmos requires an explicit
 *     one, so the handler stamps `id: uuid()` after the data spread — a client
 *     -supplied `id` never picks the document key, exactly like `.add()`.
 *   - `FieldValue.serverTimestamp()` becomes one ISO string used for both
 *     'Created At' and updatedAt — the shape scripts/lib/firestore-transform
 *     .mjs already gives migrated documents.
 *   - `critiqueDraft` is injected and defaults to a null critique: the AI
 *     model-router slice has not landed, and every scorer is specified to
 *     grade correctly with critique=null (the runEditorialCritique:false
 *     path). Wiring the real critique later changes this one default.
 *   - createdBy falls back through the Entra claim names (email is often
 *     absent on access tokens; preferred_username usually is not) before the
 *     source's literal 'admin'.
 *   - `kind` and `ideaOrigin` (ADR 0033 §4) are accepted when they name an
 *     enabled entry of the stored taxonomy and refused with a 400 naming the
 *     allowed ids otherwise; absent, the record is classified at read time
 *     from its `type` and `source`, so nothing here invents a value.
 */
import { randomUUID } from "node:crypto";
import { authoredMessage, errorResponse } from "../http/error-response.js";
import { actorName } from "../auth/actor-name.js";
import {
  normalizeContentBodyFields,
  getPrimaryContentBody,
  buildContentQualityReport,
  buildImageReadinessReport,
  buildImageLineage,
} from "./content-quality.js";
import { hasPageFurniture } from "./copied-source.js";
import { findDuplicateContent, buildDedupFields } from "./content-dedup.js";
import {
  CREATE_STATUSES_REFUSED,
  LEGACY_LIVE_STATUSES,
} from "../agent-content/admin-access.js";
import { PUBLISHING_ROLES } from "./content-status-transition.js";
import {
  addressFieldNamedIn,
  PIECE_ADDRESS_REASON,
} from "./content-update-validation.js";
import {
  serverFieldsSentIn,
  withoutServerFields,
} from "./content-create-fields.js";
import {
  originRefRefusalStatus,
  resolveOriginRef,
} from "../page-links/origin-ref.js";
import {
  normalizePublishTarget,
  SUPPORTED_PUBLISH_TARGETS,
} from "./publish-targets.js";
import {
  TaxonomyFieldError,
  validateTaxonomyFieldsWithStore,
} from "./taxonomy-fields.js";
import { planFieldCheck, recordFieldCheck } from "./content-field-list.js";
import { relationsForCreate } from "./relations-save.js";
import { frameworkFieldProblem } from "./framework-fields.js";

const json = (status, body) => ({
  status,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Statuses that must pass the quality gate to be set at creation time. */
export const QUALITY_ENFORCED_STATUSES = [
  "inspected",
  "approved",
  "forge_ready",
  "published",
];

const nullCritique = async () => null;

/**
 * Whether a create would make the item public or take it off the pipeline:
 * a published or archived status (old spellings included), a live legacy
 * `Status`, or `Live: true`. Those are a publisher's act everywhere else
 * (transitionContentStatus, publishContent), so a create asks for the same
 * role (#1888). The lists are the ones the agent key is already held to.
 */
export function createsPublicContent(data = {}) {
  return (
    CREATE_STATUSES_REFUSED.includes(
      String(data.contentStatus ?? "")
        .trim()
        .toLowerCase(),
    ) ||
    LEGACY_LIVE_STATUSES.includes(String(data.Status ?? "").trim()) ||
    data.Live === true
  );
}

/** The blocks only the interview routes write (ADR 0040); see `interviewAllowed`. */
const INTERVIEW_PRIVATE_BLOCKS = Object.freeze([
  "consent",
  "provenance",
  "interview",
  "transcription",
]);

/** True when the data asks for an interview, by its type or its publish target. */
function asksForInterview(data, normalizedType) {
  const target = String(data.publishTarget || "")
    .trim()
    .toLowerCase();
  return normalizedType === "interview" || target === "interview";
}

/**
 * The 400 body for a create whose type rules it out, or null:
 *
 *   - an interview from any caller but the interview route (ADR 0040, D9);
 *   - a framework whose `structure` is not one the site knows, held to the
 *     same list as on a save (framework-fields.js).
 */
function refusalForType(data, normalizedType, interviewAllowed) {
  if (asksForInterview(data, normalizedType) && !interviewAllowed) {
    return {
      success: false,
      code: "USE_INTERVIEW_ROUTE",
      error:
        "An interview is created through POST cms/interviews, which records the guest's consent.",
    };
  }
  const problem =
    normalizedType === "framework" ? frameworkFieldProblem(data) : "";
  return problem ? { success: false, error: problem } : null;
}

/**
 * The write path itself, separated from the HTTP shape so a second caller
 * (createContentFromRecording, #180) persists through the same dedup, quality
 * gate and document shape instead of growing a parallel one. Returns
 * `{ status, body }` in the handler's own vocabulary: 200 with `contentId`,
 * 400 unknown kind or idea origin, 409 duplicate, 422 quality gate. Throws
 * only on a store failure.
 *
 * @param {object} args
 * @param {{ queryDocs: Function, upsertDoc: Function, readDoc?: Function }} args.store
 * @param {object} args.user       The guard's user (claims), for createdBy.
 * @param {object} args.data       The content fields, as the request's `data`.
 * @param {boolean} [args.runEditorialCritique=true]
 * @param {boolean} [args.forceQualityBypass=false]
 * @param {boolean} [args.interviewAllowed=false]  Only POST cms/interviews
 *   (lib/interviews/admin.js) may create an interview: it writes the consent
 *   record from the token (ADR 0040, D9). Any other caller asking for
 *   `type: 'interview'` is answered 400, and the interview's private blocks
 *   are dropped from its data whatever type it asked for.
 * @param {Function} [args.critiqueDraft]
 * @param {() => Date} [args.now]
 * @param {() => string} [args.uuid]
 */
export async function createContentDocument({
  store,
  user,
  data,
  runEditorialCritique = true,
  forceQualityBypass = false,
  interviewAllowed = false,
  // Already checked by the caller (page-links/origin-ref.js, #1886); a
  // `data.originRef` is never stored as sent.
  originRef = null,
  critiqueDraft = nullCritique,
  now = () => new Date(),
  uuid = randomUUID,
}) {
  const requestedType = String(data.type || "").toLowerCase();
  const normalizedType = SUPPORTED_PUBLISH_TARGETS.has(requestedType)
    ? requestedType
    : "blog";
  // What the type asked for rules out, before anything is read: it is the
  // caller's mistake and costs no query.
  const typeRefusal = refusalForType(data, normalizedType, interviewAllowed);
  if (typeRefusal) return { status: 400, body: typeRefusal };
  if (!interviewAllowed) {
    data = { ...data };
    for (const key of INTERVIEW_PRIVATE_BLOCKS) delete data[key];
  }

  // Before the dedup read: a bad classification is the caller's mistake and
  // costs no query. A disabled id is refused here even though an existing
  // record may keep one (taxonomy-fields.js) — this record does not exist yet.
  let taxonomyFields;
  try {
    taxonomyFields = await validateTaxonomyFieldsWithStore(store, data);
  } catch (error) {
    if (error instanceof TaxonomyFieldError) {
      return {
        status: 400,
        body: {
          success: false,
          error: authoredMessage(error, "The kind or idea origin was refused."),
        },
      };
    }
    throw error;
  }
  const {
    kind: _kind,
    ideaOrigin: _ideaOrigin,
    originRef: _originRef,
    ...rest
    // The fields the server sets itself (content-create-fields.js, the same
    // ones a save refuses) are left out here: the Deep review, the draft
    // writer's record, the article's audio, the schedule and delete fields,
    // the review and publish stamps and the slug. A new piece starts with
    // none of them, whoever creates it.
  } = withoutServerFields(data);

  const normalizedData = normalizeContentBodyFields({
    ...rest,
    publishTarget: normalizePublishTarget(data.publishTarget, normalizedType),
    type: normalizedType,
  });

  const sourceUrl =
    normalizedData.sourceUrl ||
    normalizedData.url ||
    normalizedData["CD Url"] ||
    "";
  const duplicate = await findDuplicateContent(store, {
    url: sourceUrl,
    canonicalUrl: normalizedData.canonicalUrl,
    title: normalizedData.Title || normalizedData.title,
    // With no date of its own, the item is measured from this handler's
    // clock, not the dedup module's Date.now(), so an injected `now` holds
    // for the seven-day title window too. Same instant in production.
    publishedAt:
      normalizedData.publishedAt ||
      normalizedData.publishedDate ||
      normalizedData["Published At"] ||
      now(),
  });
  if (duplicate.duplicate) {
    return {
      status: 409,
      body: {
        success: false,
        error: "Duplicate content detected",
        duplicateReason: duplicate.reason,
        existingId: duplicate.existingId,
      },
    };
  }

  const qualityCritique =
    runEditorialCritique === false
      ? null
      : await critiqueDraft({
          title: normalizedData.Title || normalizedData.title || "",
          postContent: getPrimaryContentBody(normalizedData),
        });
  const contentQuality = buildContentQualityReport(
    normalizedData,
    qualityCritique,
  );
  const imageReadiness = buildImageReadinessReport(normalizedData);
  const requestedStatus = normalizedData.contentStatus || "draft";
  const shouldEnforceQuality =
    QUALITY_ENFORCED_STATUSES.includes(requestedStatus);
  // A page frame (copied-source.js) is refused at these statuses whatever
  // bypass the request carries, as at publish.
  if (
    shouldEnforceQuality &&
    !contentQuality.ready &&
    (forceQualityBypass !== true ||
      hasPageFurniture(contentQuality.copiedSourceSigns))
  ) {
    return {
      status: 422,
      body: {
        success: false,
        error: "Content quality gate failed",
        contentQuality,
      },
    };
  }

  const dedupFields = buildDedupFields({
    url: sourceUrl,
    canonicalUrl: normalizedData.canonicalUrl,
    title: normalizedData.Title || normalizedData.title,
  });
  const imageLineage = buildImageLineage(normalizedData);

  const timestamp = now().toISOString();
  const doc = {
    ...normalizedData,
    ...dedupFields,
    // Only when the caller classified it; a null clears nothing on a create.
    ...(taxonomyFields.kind && { kind: taxonomyFields.kind }),
    ...(taxonomyFields.ideaOrigin && { ideaOrigin: taxonomyFields.ideaOrigin }),
    ...(originRef && { originRef }),
    id: uuid(),
    contentStatus: requestedStatus,
    storageCollection: "content",
    contentQuality,
    imageReadiness,
    // Source wrote the readiness report under both names; callers read both.
    imageQuality: imageReadiness,
    imageLineage,
    createdBy: actorName(user),
    "Created At": timestamp,
    updatedAt: timestamp,
  };
  // New doc with a fresh uuid — upsert can never overwrite (matches .add()).
  await store.upsertDoc("content", doc);

  return { status: 200, body: createdAnswer(doc.id, data) };
}

/**
 * The answer to a create. A caller that sent a field the server sets itself
 * (content-create-fields.js) is told it was left out (`ignoredFields`), so
 * nobody takes a 200 to mean "scheduled". Only fields sent with a value are
 * named: a copied document often carries them as null.
 */
function createdAnswer(contentId, data) {
  const ignoredFields = serverFieldsSentIn(data);
  const answer = { success: true, contentId };
  if (ignoredFields.length > 0) answer.ignoredFields = ignoredFields;
  return answer;
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ queryDocs: Function, upsertDoc: Function, readDoc?: Function }} deps.store
 *   `readDoc` reads the taxonomy when the body names a kind or idea origin;
 *   without it the defaults apply.
 * @param {Function} [deps.critiqueDraft] async ({title, postContent}) => critique|null
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.uuid]
 */
/**
 * What the create route refuses before it reads anything, as the answer, or
 * null when the body may go on.
 */
function refuseCreate(data, role) {
  // Where a piece lives is written by the publish step and the Slug control
  // only, so a create may not set it any more than a save may (#1993).
  const addressField = addressFieldNamedIn(data);
  if (addressField) {
    return json(400, {
      success: false,
      error: `a new piece cannot set protected field: ${addressField}. ${PIECE_ADDRESS_REASON}`,
    });
  }
  // Creating content that is already public is a publisher's act, as it is
  // on every other route (#1888).
  const mayPublish = PUBLISHING_ROLES.includes(String(role || "").toLowerCase());
  return createsPublicContent(data) && !mayPublish
    ? json(403, {
        success: false,
        error:
          "publisher access required to create published, live or archived content",
      })
    : null;
}

/**
 * What refuses a create before anything is read: the route's own refusals
 * (refuseCreate), then the list of writable fields
 * (content-writable-fields.js) when it is enforced. Report-only by default:
 * a field outside the list is noted in `fieldCheck` and recorded by the
 * handler once the piece has been created.
 */
function refuseOrPlanCreate(data, auth, context, env) {
  const refusal = refuseCreate(data, auth.role);
  if (refusal) return { refusal, fieldCheck: null };
  const fieldCheck = planFieldCheck({
    route: "create",
    sent: data,
    user: auth.user,
    context,
    env,
  });
  return { refusal: fieldCheck.refusal, fieldCheck };
}

/** The create route as the agent key table spells it, for a denial row. */
const CREATE_ROUTE = Object.freeze({ method: "POST", route: "createContentItem" });

/**
 * Create a piece once what it covers has been checked (relations-save.js):
 * the create's own answer, or the answer refusing the list. Data that names
 * no `relations` goes straight to the create.
 */
async function createWithCheckedRelations(deps, args) {
  const related = await relationsForCreate(deps, {
    user: args.user,
    data: args.data,
    where: CREATE_ROUTE,
  });
  if (related.refusal) {
    const { status, error } = related.refusal;
    return { status, body: { success: false, error } };
  }
  return createContentDocument({ ...args, data: related.data });
}

export function createContentCreateHandler({
  guard,
  store,
  critiqueDraft = nullCritique,
  now = () => new Date(),
  uuid = randomUUID,
  // Read for the field list's mode (content-field-list.js): report-only
  // unless the setting says enforce.
  env = process.env,
  // Where an agent key refused a relation source is written down.
  auditDenial = null,
}) {
  return async function createContentItem(request, context) {
    const auth = await guard.requireRole(request, "editor");
    if (auth.error) return auth.error;
    const { user } = auth;

    try {
      const body = await request.json().catch(() => null);
      const sent =
        body &&
        typeof body.data === "object" &&
        body.data !== null &&
        !Array.isArray(body.data)
          ? body.data
          : {};
      // Which recording an AI draft was written from is set only by that
      // writer (content/draft-from-recording.js), which calls
      // createContentDocument itself. The server sets it itself, so this
      // route leaves it out (#2096); no screen sends it.
      // In any capitals (review of #2103).
      const data = Object.fromEntries(
        Object.entries(sent).filter(([key]) => key.toLowerCase() !== "sourcerecordingid"),
      );

      const { refusal, fieldCheck } = refuseOrPlanCreate(data, auth, context, env);
      if (refusal) return refusal;

      // Where the piece came from (#1886): checked against the record it
      // names before anything else is read or written.
      let originRef;
      try {
        originRef = await resolveOriginRef(store, data.originRef, { user });
      } catch (error) {
        const status = originRefRefusalStatus(error);
        if (!status) throw error;
        return json(status, {
          success: false,
          error: authoredMessage(error, "The originRef was refused."),
        });
      }

      const result = await createWithCheckedRelations({ store, auditDenial }, {
        store,
        user,
        data,
        originRef,
        runEditorialCritique: body?.runEditorialCritique !== false,
        forceQualityBypass: body?.forceQualityBypass === true,
        critiqueDraft,
        now,
        uuid,
      });
      if (result.status === 200) {
        await recordFieldCheck(fieldCheck, { user, store, context, now });
      }
      return json(result.status, result.body);
    } catch (error) {
      return errorResponse(
        context,
        "Failed to create content item",
        error,
        500,
        request,
      );
    }
  };
}
