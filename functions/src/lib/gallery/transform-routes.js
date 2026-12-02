/**
 * Phase 3 Gallery transform & replace-in-place routes:
 *   POST /api/cms/images/{id}/transform
 *   POST /api/cms/images/{id}/replace
 *
 * Each makes the new bytes; `commitReplacedImage` (replace-commit.js) stores
 * them and moves the row and the pages over in an order that can be resumed
 * after a failure.
 */
import { GALLERY_COLLECTIONS, json, refuse } from './shared.js';
import { parseStorageRef } from './storage-ref.js';
import { MAX_TRANSFORM_BYTES, transformImageBuffer } from './transform.js';
import { buildContentImageReplaceUpdates } from './propagate.js';
import { commitReplacedImage, requestKeyFor } from './replace-commit.js';

export { buildContentImageReplaceUpdates };

const INVALID_BODY = 'The request body must be a JSON object.';
const NO_EDIT_ASKED =
  'The request asks for no change to the image. Name at least one edit: a crop, a rotation, a flip, a size, a format or a quality.';

/**
 * The request body when it is a JSON object, else null. A body that is not
 * JSON, is empty, or is a list, a string or a number is NOT read as `{}`:
 * for an edit, `{}` would mean "every default", and the image would be
 * re-encoded and replaced by a request that asked for nothing.
 */
async function readBody(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return null;
  }
  return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
}

/** The fields that ask for an edit. The admin editor always sends a format and a quality. */
const EDIT_FIELDS = Object.freeze([
  'crop',
  'rotate',
  'flip',
  'flop',
  'maxWidth',
  'maxHeight',
  'format',
  'quality',
]);

/** Whether an edit request names at least one edit. */
const asksForAnEdit = (body) =>
  EDIT_FIELDS.some((field) => body[field] !== undefined && body[field] !== null);

/**
 * The longest base64 text that can decode to `MAX_TRANSFORM_BYTES`: four
 * characters for every three bytes, rounded up. The same arithmetic, for the
 * same reason, as `MAX_BASE64_CHARS` in admin-uploads.js, whose header
 * explains it: the length of the text is checked before it is decoded, so an
 * oversized body is refused without allocating its decoded copy.
 */
const MAX_TRANSFORM_BASE64_CHARS = Math.ceil(MAX_TRANSFORM_BYTES / 3) * 4;
const TOO_LARGE = `Image exceeds the ${MAX_TRANSFORM_BYTES} byte limit`;

function targetRefusal(id, collection) {
  if (!id) return refuse(400, 'id required');
  if (!GALLERY_COLLECTIONS.includes(collection)) return refuse(400, 'Invalid collection');
  return null;
}

async function loadTransformSource(deps, { id, collection }) {
  const { store, storage } = deps;
  const refused = targetRefusal(id, collection);
  if (refused) return refused;
  if (
    typeof storage?.readBlobForDelivery !== 'function' ||
    typeof storage?.uploadBlob !== 'function'
  ) {
    return refuse(503, 'Image storage transform is not configured');
  }
  const row = await store.readDoc(collection, id, id);
  if (!row) return refuse(404, `${collection}/${id} not found`);
  const ref = parseStorageRef(row.storagePath) || parseStorageRef(row.imageUrl);
  if (!ref) return refuse(400, 'Only Azure-hosted gallery images can be transformed');
  const existingBlob = await storage.readBlobForDelivery(ref.container, ref.blobName);
  const bytes = existingBlob?.body ?? existingBlob?.buffer;
  return bytes
    ? { ok: true, row, buffer: bytes }
    : refuse(404, 'Source image blob is missing from storage');
}

/**
 * POST /api/cms/images/{id}/transform — crop, rotate, flip, resize, and
 * re-encode an existing gallery blob via `sharp`, writing a new immutable blob.
 */
export async function transformGalleryImageRoute(deps, { request, user, context }) {
  const id = String(request.params.id || '').trim();
  const body = await readBody(request);
  if (!body) return json(400, { error: INVALID_BODY });
  if (!asksForAnEdit(body)) return json(400, { error: NO_EDIT_ASKED });
  const collection = String(body.collection || 'generated_content_images').trim();

  const source = await loadTransformSource(deps, { id, collection });
  if (!source.ok) return json(source.status, { error: source.error });

  return commitReplacedImage(deps, {
    collection,
    id,
    row: source.row,
    requestKey: requestKeyFor({ prefix: 'edited', body }),
    produce: () => transformImageBuffer(source.buffer, body),
    prefix: 'edited',
    propagateToContent: body.propagateToContent,
    user,
    context,
  });
}

function defaultFormatForContentType(contentType = '') {
  const ct = String(contentType || '').toLowerCase();
  if (ct === 'image/png') return 'png';
  if (ct === 'image/jpeg' || ct === 'image/jpg') return 'jpeg';
  return 'webp';
}

/** The new file's bytes from the request body, size-checked: the bytes, or the refusal. */
function decodeReplaceBody(body) {
  const rawBase64 = String(body.dataBase64 || '').trim();
  // Before `Buffer.from`, so a file that is too large costs one comparison
  // and not a second allocation of its full size.
  if (rawBase64.length > MAX_TRANSFORM_BASE64_CHARS) return refuse(413, TOO_LARGE);
  const inputBuffer = rawBase64 ? Buffer.from(rawBase64, 'base64') : Buffer.alloc(0);
  if (inputBuffer.length === 0) return refuse(400, 'dataBase64 is required');
  // The decoded size stays the final word: base64 tolerates padding and
  // white space, so the text's length is only an upper bound.
  if (inputBuffer.length > MAX_TRANSFORM_BYTES) return refuse(413, TOO_LARGE);
  return { ok: true, inputBuffer };
}

async function loadReplaceInput(deps, { id, collection, body }) {
  const { store, storage } = deps;
  const refused = targetRefusal(id, collection);
  if (refused) return refused;
  if (typeof storage?.uploadBlob !== 'function') {
    return refuse(503, 'Image storage upload is not configured');
  }
  const decoded = decodeReplaceBody(body);
  if (!decoded.ok) return decoded;
  const row = await store.readDoc(collection, id, id);
  return row
    ? { ok: true, row, inputBuffer: decoded.inputBuffer }
    : refuse(404, `${collection}/${id} not found`);
}

/**
 * POST /api/cms/images/{id}/replace — replace an existing gallery image's
 * binary with a newly uploaded file while preserving its ID, metadata, and
 * optionally updating every referencing content document.
 */
export async function replaceGalleryImageRoute(deps, { request, user, context }) {
  const id = String(request.params.id || '').trim();
  const body = await readBody(request);
  if (!body) return json(400, { error: INVALID_BODY });
  const collection = String(body.collection || 'generated_content_images').trim();

  const input = await loadReplaceInput(deps, { id, collection, body });
  if (!input.ok) return json(input.status, { error: input.error });

  return commitReplacedImage(deps, {
    collection,
    id,
    row: input.row,
    requestKey: requestKeyFor({ prefix: 'replaced', body, inputBuffer: input.inputBuffer }),
    produce: () =>
      transformImageBuffer(input.inputBuffer, {
        ...body,
        format: body.format || defaultFormatForContentType(body.contentType),
      }),
    prefix: 'replaced',
    propagateToContent: body.propagateToContent,
    user,
    context,
  });
}
