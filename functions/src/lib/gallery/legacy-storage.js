/**
 * Where a file of the site's old Google storage is now.
 *
 * The move to Azure (docs/history/phase-4-data-migration.md, D6) copied the
 * old bucket folder by folder and rewrote no address, so older records still
 * name the bucket, which is gone (#518). Three things follow:
 *   - `blogs`, `covers` and `certifications` went to the container of that
 *     name, which the public media route serves.
 *   - `COPIED_PRIVATE_FOLDERS` went to the private `content` container with
 *     the folder kept. The public address of such a file is its copy under
 *     the same folder in `covers`, made by recover-old-files.js when the
 *     owner asks for it (owner-approved 2026-12-24).
 *   - The media route accepts one set of characters in a path. A name with
 *     any other has its public copy under a name with those characters
 *     replaced by `_`.
 * A talk's picture is not answered here: talk-pictures.js holds the few that
 * may be served, so nothing that reads this module can reach another file of
 * the private `speakerevents` container.
 *
 * The browser works out the same address in
 * frontend/src/lib/legacyImageUrl.js, and legacyImageUrl.test.js there fails
 * if the two differ. This module imports nothing, so that test can read it.
 */
export const OLD_BUCKET = 'hybridcloudworks-61e8d.appspot.com';

const PUBLIC_FOLDERS = new Set(['blogs', 'certifications', 'covers']);
export const COPIED_PRIVATE_FOLDERS = new Set([
  'character',
  'draft-images',
  'image-gallery',
  'listen-and-learn',
  'published-images',
]);
const MAX_PATH_LENGTH = 300;

/** A file's path with every character the media route refuses replaced. */
export function servablePath(path) {
  const clean = path.replace(/[^A-Za-z0-9._/-]/g, '_').replace(/\.(?=\.)/g, '_');
  return /^[A-Za-z0-9]/.test(clean) ? clean : `x${clean}`;
}

/** Whether every part of a path is a plain name: none empty, `.`, `..` or holding a `\`. */
const isPlainPath = (parts) =>
  parts.every((part) => part !== '' && part !== '.' && part !== '..' && !part.includes('\\'));

/** The container a path in the old bucket was copied to, and its name there; null for any other folder. */
function copiedTo([folder, ...rest]) {
  if (rest.length === 0) return null;
  if (COPIED_PRIVATE_FOLDERS.has(folder)) {
    return { container: 'content', blobName: [folder, ...rest].join('/') };
  }
  if (PUBLIC_FOLDERS.has(folder)) return { container: folder, blobName: rest.join('/') };
  if (folder !== 'database' || rest.length < 2) return null;
  const [family, ...inner] = rest;
  return PUBLIC_FOLDERS.has(family)
    ? { container: family, blobName: ['database', ...inner].join('/') }
    : null;
}

/**
 * A path in the old bucket → the file the move wrote (`source`) and the file
 * the public media route serves (`target`), or null when the move copied no
 * such folder or the path is not a plain one. The two are the same file
 * unless a public copy has to be made.
 *
 * @param {string} path e.g. `image-gallery/manual/a.png`, already decoded
 */
export function legacyFile(path) {
  const parts = String(path || '').split('/');
  const source = isPlainPath(parts) ? copiedTo(parts) : null;
  if (!source) return null;
  const target = {
    container: source.container === 'content' ? 'covers' : source.container,
    blobName: servablePath(source.blobName),
  };
  return target.blobName.length <= MAX_PATH_LENGTH ? { source, target } : null;
}

const decoded = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
};

/** An address on either host of the old storage → `{ bucket, path }`, or null. */
export function legacyAddress(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  const shape = {
    'firebasestorage.googleapis.com': /^\/v0\/b\/([^/]+)\/o\/(.+)$/,
    'storage.googleapis.com': /^\/([^/]+)\/(.+)$/,
  }[parsed.hostname];
  const match = shape?.exec(parsed.pathname);
  return match ? { bucket: match[1], path: decoded(match[2]) } : null;
}
