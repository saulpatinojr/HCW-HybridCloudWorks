/**
 * Blob container allowlists, path validation, and delivery URL construction.
 *
 * Extracted so the upload path (admin-uploads.js) and the delivery path
 * (public-media.js) share one definition without importing each other. They
 * must agree — a path the uploader accepts and the reader rejects produces an
 * image that stores successfully and 404s forever — and the cheapest way to
 * guarantee agreement is a single source rather than a cycle.
 */

const MAX_PATH_LENGTH = 300;
const PATH_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/**
 * Containers the admin upload route may write to. The same five that
 * gallery-images.js `parseStorageRef` maps legacy GCS paths onto.
 */
export const UPLOAD_CONTAINERS = new Set([
  'certifications',
  'speakerevents',
  'covers',
  'blogs',
  'content',
]);

/**
 * Containers reachable anonymously through the media delivery route.
 *
 * Deliberately NOT the same set as `UPLOAD_CONTAINERS`. `content` holds raw
 * content assets, and `speakerevents` is declared private in Terraform with the
 * comment "event assets served via API" — serving either anonymously would
 * quietly undo that. Adding a container here is a disclosure decision. The one
 * exception is a fixed list of talk pictures (gallery/talk-pictures.js), which
 * public-media.js serves by name while the container stays private.
 *
 * Every entry must also appear in UPLOAD_CONTAINERS or in
 * GENERATED_MEDIA_CONTAINERS below, so that each publicly readable container
 * has exactly one declared writer. `listenandlearn` is the generated one.
 */
export const PUBLIC_MEDIA_CONTAINERS = new Set([
  'blogs',
  'covers',
  'certifications',
  'listenandlearn',
  'podcast',
]);

/**
 * Containers written by a server-side job rather than by a person.
 *
 * `listenandlearn` holds Listen & Learn episode audio, written by the
 * `generate-listen-and-learn` job through `uploadBlob` with a path it derives
 * itself (`{provider}/{examCode}/{areaSlug}.mp3`). Nothing else writes there.
 *
 * `podcast` holds podcast transcript audio (#435), written the same way by
 * the `generate-podcast-transcript` job at `article/{slug}.mp3`. Its own
 * container rather than a prefix in `listenandlearn`, for the reason its
 * Cosmos container is its own (lib/podcast/store.js): Listen & Learn is the
 * Learn section's product and the podcast is another. Anonymous delivery
 * follows the Learn precedent — the path is derivable before the transcript
 * is approved, exactly as an episode's is, and the review gate is on the
 * document that is listed, not on the bytes.
 *
 * This set exists so the separation is checkable rather than incidental. It is
 * deliberately DISJOINT from UPLOAD_CONTAINERS, and blob-paths.test.js asserts
 * that: a container that is both publicly readable and reachable from the
 * admin upload route lets any editor put an arbitrary file behind an anonymous
 * URL, which is exactly what a generated-media container must not allow.
 *
 * Until this existed, `PUBLIC_MEDIA_CONTAINERS ⊂ UPLOAD_CONTAINERS` held by
 * accident — every public container happened to be one people upload to. That
 * was a description of the world, not a control, and satisfying it here would
 * have meant opening the episode container to the upload route.
 */
export const GENERATED_MEDIA_CONTAINERS = new Set(['listenandlearn', 'podcast']);

/**
 * The blob path is caller-chosen, to preserve the existing naming scheme
 * ({docId}/images/badge-{ts}.png), but validated hard: one character class, no
 * dot-dot, no leading slash — this string becomes part of a URL and a storage
 * key.
 *
 * @param {unknown} path
 * @returns {boolean}
 */
export function isValidBlobPath(path) {
  return hasBlobPathLength(path) && PATH_PATTERN.test(path) && !path.includes('..') && !path.endsWith('/');
}

/**
 * Folders that belong to one Page's own routes and that no shared route may
 * name, in any container. `doc-vault/` holds the Doc Vault's attached .docx
 * and .pdf files in the private `content` container (doc-vault/
 * attachment-file.js): the Doc Vault is for publishers, while the upload
 * route and the gallery that also reach `content` are open to editors, so
 * those refuse a path here (admin-uploads.js, gallery/storage-ref.js).
 * `article-audio/` and `intro-music/` hold sound the server made
 * (ADR 0056); only their own routes write or hand out a file there.
 * `style-packs/` holds the zips of the site's private style packs
 * (style-packs/library.js): no route hands one out. `session-catalog/` holds
 * the owner's session sheet PDFs (#2451, session-catalog/sheet.js): only the
 * catalog's own owner-only routes read or write there.
 */
export const RESERVED_BLOB_PREFIXES = Object.freeze([
  'doc-vault/',
  'article-audio/',
  'intro-music/',
  'style-packs/',
  'session-catalog/',
]);

/**
 * A blob path as storage resolves it: `\` read as `/`, empty and `.`
 * segments dropped, and `..` taking away the segment before it. The Azure
 * SDK does the same to a blob name, so `./doc-vault/a.pdf`,
 * `x/../doc-vault/a.pdf` and `doc-vault\a.pdf` all name `doc-vault/a.pdf`.
 */
export function resolveBlobPath(path) {
  const segments = [];
  for (const segment of String(path ?? '').split(/[\\/]+/)) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return segments.join('/');
}

/**
 * True when a blob path sits in a reserved folder (see above), compared as
 * storage resolves it (resolveBlobPath), so no `.`, `..` or `\` reaches the
 * folder by another spelling. Case is ignored: `Doc-Vault/` is the same
 * folder to a person.
 */
export const isReservedBlobPath = (path) => {
  const resolved = `${resolveBlobPath(path).toLowerCase()}/`;
  return RESERVED_BLOB_PREFIXES.some((prefix) => resolved.startsWith(prefix));
};

/** A string of 1 to MAX_PATH_LENGTH characters. */
const hasBlobPathLength = (path) =>
  typeof path === 'string' && path.length > 0 && path.length <= MAX_PATH_LENGTH;

/**
 * Build the URL for a blob served through the media delivery route.
 *
 * Site-relative on purpose. This value is persisted into Cosmos as `imageUrl`,
 * and the API's hostname is deployment configuration (same-origin or a
 * separate API host is a topology choice): baking
 * an absolute URL into stored documents means a topology change silently breaks
 * every image already in the database.
 *
 * @param {string} container
 * @param {string} blobPath
 * @returns {string} e.g. `/api/public/media/covers/post-1/cover.png`
 */
export function mediaUrlFor(container, blobPath) {
  const encoded = String(blobPath)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `/api/public/media/${encodeURIComponent(container)}/${encoded}`;
}
