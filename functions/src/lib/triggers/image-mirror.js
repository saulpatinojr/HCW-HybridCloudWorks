/**
 * image-mirror.js — the three "download the external image into our storage"
 * triggers and the template-cover generator, as one factory.
 *
 * Ported from Site-Main `downloadSpeakerEventImage`, `downloadCertBadgeImage`,
 * `downloadBlogCoverImage`, `generateBlogCoverImage` (index.js, 088f458).
 * Each mirrors a URL field into a blob and writes the Rowy-shaped image array
 * the frontend reads first, plus the value marker that stops the next
 * delivery. The blob path keeps the upstream folder
 * (`{docId}/images/` inside the collection's own container), and the file
 * name carries a short hash of the source address
 * (`<name>-<12 hex>.<ext>`, `mirrorBlobPath`), so two downloads of different
 * sources for one record never write the same file: an older download that
 * finishes last cannot replace the newer picture (#1977). A file a record no
 * longer names is removed by a clean-up timer, never here:
 * `cleanupUnusedCertImages` for certifications and
 * `cleanupUnusedMirrorImages` (timers/mirror-image-cleanup.js) for talks and
 * older blogs.
 *
 * `downloadURL` is the site-relative media route for the public containers
 * (blogs, certifications — blob-paths.js mediaUrlFor). `speakerevents` is
 * declared private in Terraform ("event assets served via API"), so its
 * mirror keeps the blob as the archive copy and leaves `downloadURL` on the
 * source URL the page already shows — making that container public is a
 * disclosure decision, not a trigger's.
 *
 * A PICTURE THE SITE ALREADY HOLDS IS LINKED, NEVER COPIED (#1977). A talk
 * or a certification may name a picture from the portal's own Image Gallery
 * (or an upload), by the site's media route, relative or as a whole address
 * on one of the site's own origins (`ownSiteOrigins`). Downloading that would
 * store a second copy of a file the site already has; an address on any
 * other host is downloaded as before, whatever its path. For the two containers marked `linkOwnMedia`, the image field
 * the public pages read first is pointed at that same address instead, with
 * no download and no `ref` (the file belongs to the gallery, not to this
 * record, so nothing that tidies this record's own files may name it). That
 * also makes a new link replace an older mirrored picture on the public
 * page, and an emptied link field takes a linked picture off it
 * (`clearLink`). The older `blogs` store is left as it was.
 */
import { createHash } from 'node:crypto';
import { PUBLIC_MEDIA_CONTAINERS, mediaUrlFor } from '../blob-paths.js';
import { isDatabasePreconditionFailed } from '../cosmos-precondition.js';
import { parseStorageRef } from '../gallery/storage-ref.js';
import { siteOriginsFrom } from '../gallery/file-addresses.js';
import { PRODUCTION_ORIGINS } from '../auth/cors.js';
import {
  isExternalUrlString,
  requireImageExtension,
  fetchImage as defaultFetchImage,
} from './fetch-image.js';
import { shouldProcessValue } from './value-marker.js';
import { buildCoverSvg } from './cover-svg.js';
import { errorFacts, errorCode } from '../http/error-response.js';

export const MIRRORS = Object.freeze({
  speakerevents: {
    urlField: 'eventImageUrl',
    markerField: 'eventImageSourceUrl',
    targetField: 'images',
    blobName: 'event-image',
    tag: 'speakerEventImage',
    linkOwnMedia: true,
  },
  certifications: {
    urlField: 'imageUrl',
    markerField: 'imageSourceUrl',
    targetField: 'image',
    blobName: 'badge-image',
    tag: 'certBadgeImage',
    linkOwnMedia: true,
  },
  blogs: {
    urlField: 'contentImageUrl',
    markerField: 'contentImageSourceUrl',
    targetField: 'Cover Image',
    blobName: 'cover',
    tag: 'blogCoverImage',
  },
});

/** The Rowy-compatible image array entry. */
export function rowyImageField({ downloadURL, blobPath, contentType, size }) {
  return [{ downloadURL, name: blobPath.split('/').pop(), type: contentType, size, ref: blobPath }];
}

/** How many hex characters of the source address's hash a mirrored file's name carries. */
export const SOURCE_HASH_LENGTH = 12;

/** A short, stable hash of a source address: the same source always gives the same name. */
export function sourceHashOf(sourceUrl) {
  return createHash('sha256').update(String(sourceUrl)).digest('hex').slice(0, SOURCE_HASH_LENGTH);
}

/**
 * Where a download of `sourceUrl` is stored for one record:
 * `{id}/images/<name>-<hash>.<ext>`. One file per source, so two downloads
 * that run at once for different sources write different files (#1977).
 */
export function mirrorBlobPath(docId, blobName, sourceUrl, ext) {
  return `${docId}/images/${blobName}-${sourceHashOf(sourceUrl)}.${ext}`;
}

export function downloadUrlFor(container, blobPath, sourceUrl) {
  return PUBLIC_MEDIA_CONTAINERS.has(container) ? mediaUrlFor(container, blobPath) : sourceUrl;
}

const MEDIA_ROUTE_PREFIX = '/api/public/media/';

/** The origin of an address, or '' when it is not an http(s) address. */
function originOf(value) {
  try {
    const parsed = new URL(value);
    // An address carrying a user name or password is never the site's own:
    // the origin leaves them out, and a link would keep them (#2094 review).
    if (parsed.username || parsed.password) return '';
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.origin : '';
  } catch {
    return '';
  }
}

/**
 * The origins a whole address must be on to count as the site's own: the
 * API's public origin (`PUBLIC_API_ORIGIN`, file-addresses.js
 * `siteOriginsFrom`) and the site's production origins (auth/cors.js). An
 * address on any other host is someone else's, however its path reads, and
 * is downloaded as before (#1977 review).
 */
export function ownSiteOrigins(env = process.env) {
  return [...new Set([...siteOriginsFrom(env), ...PRODUCTION_ORIGINS].map(originOf).filter(Boolean))];
}

/** The path of a site path, or of a whole address on one of `origins`; '' otherwise. */
function ownPathOf(value, origins) {
  if (value.startsWith('/')) return value.startsWith('//') ? '' : value;
  if (!origins.includes(originOf(value))) return '';
  return new URL(value).pathname;
}

/**
 * What a value names through the site's own media route (a site path such
 * as `/api/public/media/covers/a.png`, or a whole address on one of the
 * site's own origins): 'public' for a file in a container the anonymous
 * route serves (blob-paths.js `PUBLIC_MEDIA_CONTAINERS`), 'private' for a
 * file in any other container, which that route answers 404 for, and ''
 * when it names no file through the route (#2094 review).
 *
 * @param {unknown} value
 * @param {string[]} [origins] from `ownSiteOrigins`
 * @returns {'public' | 'private' | ''}
 */
export function ownMediaKind(value, origins = ownSiteOrigins()) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || !ownPathOf(text, origins).startsWith(MEDIA_ROUTE_PREFIX)) return '';
  const ref = parseStorageRef(text);
  if (!ref) return '';
  return PUBLIC_MEDIA_CONTAINERS.has(ref.container) ? 'public' : 'private';
}

/** Whether a value names a file the site serves publicly through its own media route. */
export function isOwnMediaAddress(value, origins = ownSiteOrigins()) {
  return ownMediaKind(value, origins) === 'public';
}

/** The image field for a picture the site already holds: its address, no copy, no `ref`. */
export function linkedImageField(address) {
  const name = (parseStorageRef(address)?.blobName || '').split('/').pop();
  return [{ downloadURL: address, name }];
}

/**
 * Whether the image field is one this module LINKED (never one it
 * downloaded): one entry, no `ref`, naming exactly the marker's address.
 */
export function isLinkedField(field, marker) {
  if (!Array.isArray(field) || field.length !== 1 || !marker) return false;
  const [entry] = field;
  return Boolean(entry) && typeof entry === 'object' && !('ref' in entry) && entry.downloadURL === marker;
}

/**
 * One patch, guarded by the version the feed delivered. A record with no
 * version is not written (the write would be unguarded); a record saved
 * again since the delivery is left alone, because that save brings its own
 * delivery, which decides again.
 * @returns {Promise<string>} '' when written, otherwise the reason it was not
 */
async function guardedPatch(store, container, doc, updates) {
  if (!doc._etag) return 'no_version';
  try {
    await store.patchDoc(container, doc.id, updates, { ifMatch: doc._etag });
    return '';
  } catch (err) {
    if (isDatabasePreconditionFailed(err)) return 'changed_since_read';
    throw err;
  }
}

/** Point the image field at the site's own file and write the marker. */
async function linkOwnMedia({ store, log }, container, doc, address) {
  const spec = MIRRORS[container];
  const skipped = await guardedPatch(store, container, doc, {
    [spec.targetField]: linkedImageField(address),
    [spec.markerField]: address,
  });
  if (skipped) return { mirrored: false, reason: skipped };
  log.log?.(`[${spec.tag}] Linked a site picture for a ${container} document`);
  return { mirrored: false, linked: true, reason: 'linked_own_media' };
}

/**
 * The link field was emptied: a picture this module linked is taken off too,
 * so the public page stops showing it. A downloaded copy (it has a `ref`) is
 * left as it was, and no file is deleted here.
 * @returns {Promise<{ mirrored: boolean, reason: string } | null>} null when there is nothing to clear
 */
async function clearLink({ store, log }, container, doc) {
  const spec = MIRRORS[container];
  if (!isLinkedField(doc[spec.targetField], doc[spec.markerField])) return null;
  const skipped = await guardedPatch(store, container, doc, {
    [spec.targetField]: undefined,
    [spec.markerField]: undefined,
  });
  if (skipped) return { mirrored: false, reason: skipped };
  log.log?.(`[${spec.tag}] Cleared a linked site picture for a ${container} document`);
  return { mirrored: false, reason: 'cleared_link' };
}

const isBlank = (value) =>
  value === undefined || value === null || (typeof value === 'string' && !value.trim());

/** Fetch the image and store it with its marker. The result `mirror` reports. */
async function storeMirror({ store, storage, fetchImage, log }, container, doc, newUrl) {
  const spec = MIRRORS[container];
  // A delivery with no version could only be written unguarded, so nothing
  // is downloaded or written for it (#2094 review).
  if (!doc._etag) return { mirrored: false, reason: 'no_version' };
  log.log?.(`[${spec.tag}] Downloading for a ${container} document`);
  const fetched = await fetchImage(newUrl);
  // Not an image, so not a mirror (#415). The marker is deliberately not
  // written: an editor who replaces the video with a picture gets it
  // mirrored on the next write, exactly as after a fetch failure.
  if (fetched.refused) {
    // The refusal's code, not its sentence: the sentence quotes the
    // remote server's Content-Type, which is text the far end chose (#1802).
    log.warn?.(`[${spec.tag}] Refused for a ${container} document: ${fetched.refused}`);
    return { mirrored: false, reason: `refused: ${fetched.refused}` };
  }
  const { buffer, contentType } = fetched;
  const ext = requireImageExtension(contentType);
  const blobPath = mirrorBlobPath(doc.id, spec.blobName, newUrl, ext);
  await storage.uploadBlob(container, blobPath, buffer, contentType, { metadata: { sourceUrl: newUrl } });
  const field = rowyImageField({
    downloadURL: downloadUrlFor(container, blobPath, newUrl),
    blobPath,
    contentType,
    size: buffer.length,
  });
  // Marker written in the same patch, after the upload succeeded. A file
  // an earlier mirror of this record wrote, which the field named before
  // this write or before a link replaced it, is no longer named by the
  // record; for a certification the daily `cleanupUnusedCertImages`
  // (timers/cert-image-cleanup.js) is what removes such a file. Nothing
  // here deletes one.
  //
  // The write is guarded by the delivery's version (#2094 review). When the
  // record was saved again meanwhile, the copy just uploaded is not made its
  // picture: that save brings its own delivery, which decides again. The
  // uploaded file is left where it is, not deleted here: the same source
  // gives the same file name, so the record's current picture may already
  // name it, and a file no record names is removed by the clean-up timer
  // (cert-image-cleanup.js, mirror-image-cleanup.js).
  const skipped = await guardedPatch(store, container, doc, {
    [spec.targetField]: field,
    [spec.markerField]: newUrl,
  });
  if (skipped) {
    log.warn?.(`[${spec.tag}] A ${container} document changed after this delivery; its picture was not updated`);
    return { mirrored: false, reason: skipped };
  }
  log.log?.(`[${spec.tag}] Stored an image for a ${container} document`);
  return { mirrored: true, reason: 'mirrored' };
}

const NOT_EXTERNAL = Object.freeze({ mirrored: false, reason: 'not_external_url' });

/** Run one write step; a failure is logged and reported, never thrown. */
async function reportingFailure(d, container, step) {
  try {
    return await step();
  } catch (err) {
    d.log.error?.(`[${MIRRORS[container].tag}] Failed for a ${container} document: ${errorFacts(err)}`);
    return { mirrored: false, reason: `error: ${errorCode(err)}` };
  }
}

/**
 * Mirror one document's URL field if it is a new external URL. Swallows
 * errors (logged): the marker is written only after success, so the next
 * write retries.
 * @returns {Promise<{ mirrored: boolean, reason: string }>}
 */
/**
 * The first decision about a link: what kind of own-media address it is,
 * or the answer when there is nothing to do. A file in a private container
 * of the site (`speakerevents`) is left as it is, neither linked nor
 * downloaded: the public media route answers 404 for it, so a link would
 * show a broken picture and a download from the site's own route could
 * never succeed (#2094 review).
 * @returns {{ ownMedia: boolean } | { answer: { mirrored: boolean, reason: string } }}
 */
function routeOf(spec, newUrl, origins) {
  const kind = spec.linkOwnMedia === true ? ownMediaKind(newUrl, origins) : '';
  if (kind === 'private') return { answer: { mirrored: false, reason: 'private_media' } };
  if (kind === 'public') return { ownMedia: true };
  return isExternalUrlString(newUrl) ? { ownMedia: false } : { answer: { ...NOT_EXTERNAL } };
}

async function mirror(d, container, doc) {
  const spec = MIRRORS[container];
  const newUrl = doc?.[spec.urlField];
  if (spec.linkOwnMedia === true && isBlank(newUrl)) {
    return reportingFailure(d, container, async () => (await clearLink(d, container, doc)) || { ...NOT_EXTERNAL });
  }
  const route = routeOf(spec, newUrl, d.origins);
  if (route.answer) return route.answer;
  const { ownMedia } = route;
  // A record whose marker already names this gallery address, but whose
  // picture field still holds a downloaded copy (a `ref`, from before the
  // site's own pictures were linked), is linked now, on this delivery, not
  // only when its address next changes (#1977). The marker alone would say
  // "already done", so the field is read as well. The write is guarded by
  // the delivery's version, so a stale snapshot changes nothing.
  if (ownMedia && !isLinkedField(doc[spec.targetField], newUrl)) {
    return reportingFailure(d, container, () => linkOwnMedia(d, container, doc, newUrl));
  }
  const decision = await shouldProcessValue({
    value: newUrl,
    snapshotMarker: doc[spec.markerField],
    readLiveMarker: async () =>
      (await d.store.readDoc(container, doc.id, doc.id))?.[spec.markerField],
  });
  if (!decision.process) return { mirrored: false, reason: decision.reason };

  return reportingFailure(d, container, () =>
    ownMedia ? linkOwnMedia(d, container, doc, newUrl) : storeMirror(d, container, doc, newUrl)
  );
}

/** Whether a blog already has a cover: a non-empty image array, or an image object with an address. */
function hasCover(cover) {
  if (Array.isArray(cover)) return cover.length > 0;
  return Boolean(cover && typeof cover === 'object' && cover.downloadURL);
}

/** Why a blog with a title gets no template cover, or null when it should get one. */
function coverSkipReason(doc) {
  if (doc.contentImageUrl && String(doc.contentImageUrl).startsWith('http')) return 'has_content_image_url';
  if (hasCover(doc['Cover Image'])) return 'has_cover';
  if (doc.generatedCover === true) return 'already_generated';
  return null;
}

/** Build, upload and record the branded cover. */
async function storeTemplateCover({ store, storage, log }, doc, title) {
  const svg = buildCoverSvg(doc['Cloud Provider'] || 'Azure', title, doc.category || 'Update');
  const blobPath = `${doc.id}/images/generated-cover.svg`;
  const buffer = Buffer.from(svg, 'utf8');
  await storage.uploadBlob('blogs', blobPath, buffer, 'image/svg+xml', {
    metadata: { sourceUrl: 'generated' },
  });
  const field = rowyImageField({
    downloadURL: mediaUrlFor('blogs', blobPath),
    blobPath,
    contentType: 'image/svg+xml',
    size: buffer.length,
  });
  await store.patchDoc('blogs', doc.id, { 'Cover Image': field, generatedCover: true });
  log.log?.('[generateCover] Generated a template cover for a blog');
}

/**
 * Generate the branded template cover for a blog with a title but no image
 * source and no cover. Decides from current state alone.
 * @returns {Promise<{ generated: boolean, reason: string }>}
 */
async function generateTemplateCover(d, doc) {
  const title = doc?.Title || doc?.title;
  if (!title) return { generated: false, reason: 'no_title' };
  const skip = coverSkipReason(doc);
  if (skip) return { generated: false, reason: skip };
  try {
    await storeTemplateCover(d, doc, title);
    return { generated: true, reason: 'generated' };
  } catch (err) {
    d.log.error?.(`[generateCover] Failed for a blog: ${errorFacts(err)}`);
    return { generated: false, reason: `error: ${errorCode(err)}` };
  }
}

/**
 * @param {object} deps
 * @param {{ readDoc: Function, patchDoc: Function }} deps.store
 * @param {{ uploadBlob: Function }} deps.storage - uploadBlob(container, blobName, content, contentType, { metadata })
 * @param {(url: string) => Promise<{buffer?: Buffer, contentType: string, refused?: string, reason?: string}>} [deps.fetchImage]
 * @param {{ log?: Function, warn?: Function, error?: Function }} [deps.log]
 * @param {Record<string, string | undefined>} [deps.env] where `PUBLIC_API_ORIGIN` is read
 */
export function createImageMirror({
  store,
  storage,
  fetchImage = defaultFetchImage,
  log = {},
  env = process.env,
}) {
  const d = { store, storage, fetchImage, log, origins: ownSiteOrigins(env) };
  return {
    mirror: (container, doc) => mirror(d, container, doc),
    generateTemplateCover: (doc) => generateTemplateCover(d, doc),
  };
}
