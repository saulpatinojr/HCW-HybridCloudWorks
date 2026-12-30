/**
 * publishSnapshot RPC — writes the public `_snapshots/{collection}` documents
 * the About page and speaking-events widget read. Ported from Site-Main
 * lib/snapshots.js + index.js :5431.
 *
 * The certification sanitizer is the security boundary here: only
 * display:true certs, only the whitelisted fields — the snapshot path must
 * never leak more than the build-time static JSON does (hidden certs,
 * descriptions, learn URLs, _updatedAt). Carried verbatim, including the
 * GeoPoint flattening fix (private {_latitude,_longitude} keys crashed the
 * About page renderer).
 */
const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

import { errorResponse } from './http/error-response.js';
import { heldBackByStatus, sanitizeSpeakerEvent } from './snapshots-speaker-event.js';
import { compactObject, getFirst, sanitizeImageValue, serializeValue } from './snapshots-values.js';
import { cleanPrerequisites } from './admin-crud/cert-prerequisites.js';
import { publicEvidenceOf, publicLinks } from './certifications/public-evidence.js';

// The talk sanitizer and the value helper are part of this file's surface for its callers and tests.
export { heldBackByStatus, sanitizeSpeakerEvent, serializeValue };
import { legacyBadgePath } from './legacy-badge-url.js';
import { repointLegacyBadges } from './snapshot-badges.js';

/**
 * The plain badge URL the snapshot carries. The editor writes `imageUrl`
 * (CertEditor.jsx) and the migrated rows carry `credentialImage`; the first
 * that is not a dead legacy reference wins, the editor's field first, so a
 * badge re-uploaded over a migrated row reaches the page (#870 review).
 * With every candidate legacy, the first defined is kept as before: the
 * page skips it and shows the placeholder.
 */
const BADGE_URL_FIELDS = ['imageUrl', 'ImageUrl', 'image_url', 'credentialImage', 'CredentialImage'];
function publishedBadgeUrl(doc) {
  const values = BADGE_URL_FIELDS.map((key) => doc[key]).filter(
    (value) => value !== undefined && value !== null && value !== ''
  );
  return values.find((value) => legacyBadgePath(value) === null) ?? values[0];
}

export function sanitizeCertification(doc) {
  if (getFirst(doc, ['display', 'Display']) !== true) return null;

  return compactObject({
    id: doc.id,
    name: getFirst(doc, ['name', 'Name']),
    Name: doc.Name,
    issuer: getFirst(doc, ['issuer', 'Issuer']),
    Issuer: doc.Issuer,
    issueDate: getFirst(doc, ['issueDate', 'issue_date', 'IssueDate']),
    expDate: getFirst(doc, ['expDate', 'exp_date', 'ExpDate']),
    certState: getFirst(doc, ['certState', 'isValid', 'is_valid', 'cert_state']),
    code: getFirst(doc, ['code', 'Code']),
    verifyUrl: getFirst(doc, ['verifyUrl', 'verify_url', 'VerifyUrl']),
    image: sanitizeImageValue(getFirst(doc, ['image', 'Image', 'badge', 'Badge'])),
    credentialImage: sanitizeImageValue(publishedBadgeUrl(doc)),
    displayOrder: getFirst(doc, ['displayOrder', 'display_order', 'DisplayOrder']),
    tags: getFirst(doc, ['tags', 'Tags']),
    // "Feature in Spotlight" had no public effect because this list dropped
    // it (ADR 0033 §1); the About page now leads with featured certs.
    featured: getFirst(doc, ['featured', 'Featured']) === true ? true : undefined,
    display: true,
  });
}

/**
 * What the public pages need beside the rows: the Sessionize speaker id the
 * widget should read live, the speaker profile (bio, headshot, links), and
 * the page the "Book time with me" button opens. All are saved on `admin_settings/integrations`; publishing copies
 * them into the snapshot so the widget never carries a hard-coded id and
 * reads nothing admin-gated. Only when the store can read documents.
 */
async function speakerMeta(store) {
  if (typeof store.readDoc !== 'function') return undefined;
  let settings = null;
  try {
    settings = await store.readDoc('admin_settings', 'integrations', 'integrations');
  } catch {
    return undefined;
  }
  if (!settings) return undefined;
  const speakerId = String(settings.sessionizeSpeakerId || '').trim();
  const profile = settings.speakerProfile;
  const bookingUrl = String(settings.bookingUrl || '').trim();
  return compactObject({
    speakerId: speakerId || undefined,
    bookingUrl: /^https:\/\//i.test(bookingUrl) ? bookingUrl : undefined,
    speakerProfile:
      profile && typeof profile === 'object'
        ? compactObject({
            name: profile.name,
            bio: profile.bio,
            headshotUrl: profile.headshotUrl,
            links: Array.isArray(profile.links)
              ? profile.links
                  .filter(
                    (l) => l && typeof l === 'object' && /^https?:\/\//i.test(String(l.url || ''))
                  )
                  .map((l) => ({ label: l.label || l.url, url: l.url }))
              : undefined,
          })
        : undefined,
  });
}

const SANITIZERS = {
  certifications: sanitizeCertification,
  speakerevents: sanitizeSpeakerEvent,
};

const SNAPSHOT_COLLECTIONS = ['certifications', 'speakerevents'];

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ queryDocs: Function, upsertDoc: Function, readDoc?: Function, patchDoc?: Function }} deps.store
 * @param {{ headBlobForDelivery: Function }|null} [deps.storage] blob storage; with none, legacy badges are left as they are
 * @param {() => Date} [deps.now]
 * @param {object} [deps.log]
 */
export function createSnapshotPublishHandlers({
  guard,
  store,
  storage = null,
  now = () => new Date(),
  log = console,
}) {
  const deps = {
    guard,
    store,
    now,
    log,
    blobExists: storage?.headBlobForDelivery
      ? async (path) => Boolean(await storage.headBlobForDelivery('certifications', path))
      : null,
    patch: store?.patchDoc
      ? (id, changes, etag) =>
          store.patchDoc('certifications', id, changes, etag ? { ifMatch: etag } : {})
      : null,
    reread: store?.readDoc ? (id) => store.readDoc('certifications', id) : null,
  };
  const publishSnapshots = (collectionNames = SNAPSHOT_COLLECTIONS) =>
    publishCollections(deps, collectionNames);

  return {
    // The weekly reVerifyCertifications timer (schedulers.js) republishes
    // through this after it marks a certificate expired, revoked or renewed.
    // It was wired to `snapshots.publishSnapshots` since the port and this
    // object never carried it, so that branch threw "is not a function" after
    // the patches were written and the snapshot stayed stale (#868, found
    // 2026-10-05). The timers test pins the name now.
    publishSnapshots,

    /** POST /api/publishSnapshot — editor. */
    publishSnapshot: (request, context) => publishSnapshot(deps, publishSnapshots, request, context),
  };
}

/** Write the `_snapshots` document of each collection; the counts, the stamp and the legacy badge outcome. */
async function publishCollections(deps, collectionNames) {
  const { store, now, blobExists, patch, reread, log } = deps;
  const generatedAt = now().toISOString();
  const results = {};
  const heldBack = {};
  let legacyBadges;

  for (const collectionName of collectionNames) {
    let rows = await store.queryDocs(collectionName, 'SELECT TOP 2000 * FROM c', []);
    if (collectionName === 'certifications' && blobExists) {
      const outcome = await repointLegacyBadges(rows, { blobExists, patch, reread, log });
      rows = outcome.rows;
      legacyBadges = { repointed: outcome.repointed, missing: outcome.missing };
    }
    let items = snapshotItems(collectionName, rows);
    if (collectionName === 'certifications') items = await withLinksOut(store, rows, items, log);
    if (collectionName === 'speakerevents') {
      const held = rows.filter(heldBackByStatus).length;
      if (held > 0) heldBack[collectionName] = held;
    }
    const meta = collectionName === 'speakerevents' ? await speakerMeta(store) : undefined;
    // `publishedAt` is the name the public pages compare against the
    // build-time JSON's stamp (ADR 0033, Spotlight slice: the newer of the
    // two wins); `generatedAt` stays for every existing reader.
    await store.upsertDoc('_snapshots', {
      id: collectionName,
      generatedAt,
      publishedAt: generatedAt,
      items,
      ...(meta && Object.keys(meta).length ? { meta } : {}),
    });
    results[collectionName] = items.length;
  }

  return {
    results,
    generatedAt,
    ...(legacyBadges ? { legacyBadges } : {}),
    ...(Object.keys(heldBack).length ? { heldBackByStatus: heldBack } : {}),
  };
}

/**
 * Each published certification with what it links to (owner decision
 * 2026-12-26), added here and not in sanitizeCertification because both need
 * more than the one row:
 *
 *   - `prerequisites`: the ids of its prerequisites that are themselves in
 *     this list. One that is hidden or deleted is left out, so the public
 *     list never names a certification it does not show.
 *   - `evidence`: only the links and Doc Vault files the owner ticked for
 *     the public site (certifications/public-evidence.js). Evidence that is
 *     not ticked never reaches the list.
 *
 * A row with neither gains nothing, so an older page reads it as before.
 */
async function withLinksOut(store, rows, items, log) {
  const shown = new Set(items.map((item) => item.id));
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const canReadVault = typeof store.readDoc === 'function';
  const out = [];
  for (const item of items) {
    const row = rowById.get(item.id) || {};
    const prerequisites = cleanPrerequisites(row.prerequisites, item.id).filter((id) =>
      shown.has(id)
    );
    const evidence = canReadVault
      ? await publicEvidenceOf(store, row, log)
      : publicLinks(row).map((link) => ({ type: 'link', ...link }));
    out.push({
      ...item,
      ...(prerequisites.length ? { prerequisites } : {}),
      ...(evidence.length ? { evidence } : {}),
    });
  }
  return out;
}

/** The rows as the snapshot carries them: serialised, then through the collection's sanitizer if it has one. */
function snapshotItems(collectionName, rows) {
  const items = rows.map((d) => serializeValue(d));
  const sanitize = SANITIZERS[collectionName];
  return sanitize ? items.map(sanitize).filter(Boolean) : items;
}

/** POST /api/publishSnapshot — editor. */
async function publishSnapshot({ guard }, publishSnapshots, request, context) {
  const auth = await guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const { results, generatedAt, legacyBadges, heldBackByStatus: held } = await publishSnapshots();
    // `heldBackByStatus` is there only when a talk ticked for display was
    // kept out of the public list by its status, so the owner is told.
    return json(200, {
      ...results,
      generatedAt,
      ...(legacyBadges ? { legacyBadges } : {}),
      ...(held ? { heldBackByStatus: held } : {}),
    });
  } catch (error) {
    return errorResponse(context, 'Failed to publish snapshots', error, 500, request);
  }
}
