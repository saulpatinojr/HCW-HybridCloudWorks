/**
 * certifications.js — the certification routes of the admin CRUD surface
 * (CertificationsPage.jsx): list ALL docs (the page filters/sorts client-side
 * on display_order), create stamps _createdAt/_updatedAt, edits are PARTIAL
 * patches stamping _updatedAt — the page's patchCert() sends single-field
 * toggles, so a whole-doc replace would drop everything else. Every route
 * sits behind the editor role guard.
 *
 * Each handler body is a module-level function over `ctx` (guard, store,
 * storage, now, uuid); the factory at the bottom only wires them.
 */
import { json, listAllHandler, validBody } from '../http/admin-handler.js';
import { recordMutationAudit } from '../audit.js';
import {
  checkNewCertification,
  isCertImagePath,
  validateCertification,
} from './certification-rules.js';
import { errorFacts } from '../http/error-response.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { hasPublicDocument, makesDocumentPublic, opensDocument } from './cert-evidence-files.js';

/**
 * The role a save needs beyond editor: publisher, when it would tick a Doc
 * Vault document for the public site. The vault's own routes need that role
 * (its DOC_VAULT_ROLE), so a lower role must not be able to
 * let one of its documents out through a certification. Answers the refusal,
 * or null when the save may go on.
 */
async function refuseVaultPublish(ctx, request, value, existing = null) {
  const next = { ...existing, ...value };
  // A new tick, or displaying a hidden certification whose documents are ticked.
  const ticks = makesDocumentPublic(next.evidenceFiles, existing?.evidenceFiles);
  if (!ticks && !opensDocument(next, existing)) return null;
  const auth = await ctx.guard.requireRole(request, 'publisher');
  return auth.error || null;
}

/**
 * The write condition of a PATCH. The publisher check above is decided from
 * the certification as it was read, so when the save would leave a ticked
 * document on it, the write goes through only if nothing changed in between:
 * otherwise an editor's save that re-sends a tick could put back one the
 * publisher removed a moment earlier. Any other save writes as before.
 */
function patchCondition(value, existing) {
  const next = { ...existing, ...value };
  return hasPublicDocument(next) && existing._etag ? { ifMatch: existing._etag } : {};
}

/**
 * Store a new certification (`value` from checkNewCertification) and its
 * audit row. Used by the route below and by the Cert tracker's **Mark as
 * passed**, so there is one way a certification is written. The caller has
 * checked the role.
 */
export async function storeNewCertification({ store, now, uuid }, { id, value, user, context }) {
  const nowIso = now().toISOString();
  const doc = { ...value, id, _createdAt: nowIso, _updatedAt: nowIso };
  await store.upsertDoc('certifications', doc);
  await recordMutationAudit(store, {
    action: 'certification_created',
    actor: user,
    resource: `certifications:${doc.id}`,
    before: null,
    after: doc,
    now,
    uuid,
    context,
  });
  return doc;
}

/**
 * Write the changed fields of a stored certification (`value` from
 * validateCertification) and its audit row. Shared like storeNewCertification.
 */
export async function storeCertificationPatch({ store, now, uuid }, { existing, value, user, context }) {
  const updated = await store.patchDoc(
    'certifications',
    existing.id,
    { ...value, _updatedAt: now().toISOString() },
    patchCondition(value, existing)
  );
  await recordMutationAudit(store, {
    action: 'certification_updated',
    actor: user,
    resource: `certifications:${existing.id}`,
    before: existing,
    after: updated,
    now,
    uuid,
    context,
  });
  return updated;
}

/** POST /api/cms/certifications — create; name is the page's one required field. */
async function createCertification(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const checked = checkNewCertification(validBody(await request.json().catch(() => null)));
    if (checked.error) return json(400, { error: checked.error });
    const refused = await refuseVaultPublish(ctx, request, checked.value);
    if (refused) return refused;

    // The id is never client-chosen, which matches addDoc semantics.
    const doc = await storeNewCertification(ctx, { id: ctx.uuid(), value: checked.value, user: auth.user, context });
    return json(200, { success: true, id: doc.id, item: doc });
  } catch (error) {
    context.error('createCertification failed:', errorFacts(error));
    return json(500, { error: 'Failed to create certification' });
  }
}

/**
 * Route id, body and stored document of a PATCH, checked in that order:
 * `{ id, value }` or `{ error }` holding the response that refuses it.
 */
async function prepareCertificationPatch(store, request) {
  const id = String(request.params.id || '').trim();
  if (!id) return { error: json(400, { error: 'id required' }) };
  const body = validBody(await request.json().catch(() => null));
  if (!body || Object.keys(body).length === 0) {
    return { error: json(400, { error: 'Body must be a non-empty JSON object' }) };
  }
  const existing = await store.readDoc('certifications', id, id);
  if (!existing) return { error: json(404, { error: `certification ${id} not found` }) };
  const checked = validateCertification(body, existing);
  return checked.error
    ? { error: json(400, { error: checked.error }) }
    : { id, value: checked.value, existing };
}

/** A checked PATCH that the caller's role also permits: prepareCertificationPatch, then the publisher check. */
async function permittedCertificationPatch(ctx, request) {
  const prepared = await prepareCertificationPatch(ctx.store, request);
  if (prepared.error) return prepared;
  const refused = await refuseVaultPublish(ctx, request, prepared.value, prepared.existing);
  return refused ? { error: refused } : prepared;
}

/** What a failed PATCH answers: "reload" when the certification changed under the save, else a plain 500. */
function patchFailure(error, context) {
  if (isPreconditionFailed(error)) {
    return json(409, {
      error:
        'This certification was changed by someone else while you were saving. Reload it and save again.',
    });
  }
  context.error('patchCertification failed:', errorFacts(error));
  return json(500, { error: 'Failed to update certification' });
}

/** PATCH /api/cms/certifications/{id} — partial update, stamps _updatedAt. */
async function patchCertification(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const prepared = await permittedCertificationPatch(ctx, request);
    if (prepared.error) return prepared.error;
    const updated = await storeCertificationPatch(ctx, { ...prepared, user: auth.user, context });
    return json(200, { success: true, item: updated });
  } catch (error) {
    return patchFailure(error, context);
  }
}

/** Delete an abandoned badge upload: only at a cert image path, never one a stored certification still references. */
async function deleteCertImage({ store, storage }, path) {
  if (!isCertImagePath(path)) {
    return json(400, { error: 'path must be a certification image path ({docId}/images/…)' });
  }
  const referencing = await store.queryDocs(
    'certifications',
    'SELECT TOP 1 c.id FROM c WHERE CONTAINS(c.imageUrl, @path)',
    [{ name: '@path', value: path }]
  );
  if (referencing.length > 0) {
    return json(409, { error: 'A stored certification still references this image' });
  }
  await storage.deleteBlob('certifications', path);
  return json(200, { success: true, path });
}

/**
 * DELETE /api/cms/certifications/images — body `{ path }`. The editor's
 * cancel path: a badge uploaded and then abandoned would otherwise sit
 * in the container until the nightly cleanup's seven-day rule (ADR 0033,
 * Spotlight slice). Only `{docId}/images/…` paths, and never a blob a
 * stored certification still references.
 */
async function deleteCertificationImage(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    if (!ctx.storage?.deleteBlob) return json(503, { error: 'Blob storage is not configured' });
    const body = validBody(await request.json().catch(() => null));
    const path = String(body?.path || '').trim();
    const res = await deleteCertImage(ctx, path);
    if (res.status === 200) {
      await recordMutationAudit(ctx.store, {
        action: 'certification_image_deleted',
        actor: auth.user,
        resource: `certifications:image:${path}`,
        details: { path },
        now: ctx.now,
        uuid: ctx.uuid,
        context,
      });
    }
    return res;
  } catch (error) {
    context.error('deleteCertificationImage failed:', errorFacts(error));
    return json(500, { error: 'Failed to delete certification image' });
  }
}

/** DELETE /api/cms/certifications/{id} */
async function deleteCertification(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const id = String(request.params.id || '').trim();
    if (!id) return json(400, { error: 'id required' });
    const existing = await ctx.store.readDoc('certifications', id, id).catch(() => null);
    await ctx.store.deleteDoc('certifications', id);
    await recordMutationAudit(ctx.store, {
      action: 'certification_deleted',
      actor: auth.user,
      resource: `certifications:${id}`,
      before: existing,
      after: null,
      now: ctx.now,
      uuid: ctx.uuid,
      context,
    });
    return json(200, { success: true });
  } catch (error) {
    context.error('deleteCertification failed:', errorFacts(error));
    return json(500, { error: 'Failed to delete certification' });
  }
}

/**
 * @param {{ guard: object, store: object, storage: object|null, now: () => Date, uuid: () => string }} ctx
 */
export function createCertificationHandlers(ctx) {
  return {
    /** GET /api/cms/certifications — all docs; the page sorts client-side. */
    listCertifications: listAllHandler(ctx, {
      container: 'certifications',
      name: 'listCertifications',
      failure: 'Failed to list certifications',
    }),
    createCertification: (request, context) => createCertification(ctx, request, context),
    patchCertification: (request, context) => patchCertification(ctx, request, context),
    deleteCertificationImage: (request, context) => deleteCertificationImage(ctx, request, context),
    deleteCertification: (request, context) => deleteCertification(ctx, request, context),
  };
}
