/**
 * Where a picture from the site's old Google storage lives now.
 *
 * Before the move to Azure, pictures were stored in a Google (Firebase) bucket, and older records
 * still name them there. That bucket is gone (#518), but its files were copied to Azure Blob
 * Storage under the same folder and name (docs/history/phase-4-data-migration.md, D6). On
 * 2026-12-24, 21 of the 28 old addresses the published pages name opened from Azure.
 *
 * Two spellings of one file, both answered with the media route's address:
 *   https://firebasestorage.googleapis.com/v0/b/<bucket>/o/covers%2Fa.png?alt=media
 *   https://storage.googleapis.com/<bucket>/covers/a.png
 *     -> /api/public/media/covers/a.png
 *
 * Only this site's own bucket. `blogs`, `covers` and `certifications` are served as they were
 * copied. The folders in COPIED_PRIVATE went to private storage, and are served from a copy under
 * `covers` once "Bring back old pictures" on the Image Gallery has made it. Talk pictures stay in
 * the private `speakerevents` container, and the server hands out only the ones on its own list
 * (functions/src/lib/gallery/talk-pictures.js). Whether a file is there is not known here, so
 * whatever draws one hides a picture that fails to load. The server holds the same rules in
 * functions/src/lib/gallery/legacy-storage.js, which says why, and legacyImageUrl.test.js fails if
 * the two differ.
 */
const OLD_BUCKET = 'hybridcloudworks-61e8d.appspot.com';
const PUBLIC_FOLDERS = new Set(['blogs', 'certifications', 'covers', 'speakerevents']);
const COPIED_PRIVATE = new Set([
  'character',
  'draft-images',
  'image-gallery',
  'listen-and-learn',
  'published-images',
]);
const MAX_PATH_LENGTH = 300;

const HOSTS = {
  'firebasestorage.googleapis.com': `/v0/b/${OLD_BUCKET}/o/`,
  'storage.googleapis.com': `/${OLD_BUCKET}/`,
};

const parse = (value) => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

const decode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
};

/** Any address on the two retired storage hosts, this site's bucket or not. */
export const isRetiredStorageUrl = (value) => Object.hasOwn(HOSTS, parse(value)?.hostname ?? '');

/** A file's path with every character the media route refuses replaced. */
function servablePath(path) {
  const clean = path.replace(/[^A-Za-z0-9._/-]/g, '_').replace(/\.(?=\.)/g, '_');
  return /^[A-Za-z0-9]/.test(clean) ? clean : `x${clean}`;
}

const isPlainPath = (parts) =>
  parts.every((part) => part !== '' && part !== '.' && part !== '..' && !part.includes('\\'));

/** The container and path a file in the old bucket is served from, or null for any other folder. */
function servedFrom([folder, ...rest]) {
  if (rest.length === 0) return null;
  if (COPIED_PRIVATE.has(folder)) return ['covers', [folder, ...rest].join('/')];
  if (PUBLIC_FOLDERS.has(folder)) return [folder, rest.join('/')];
  const [family, ...inner] = rest;
  return folder === 'database' && inner.length > 0 && PUBLIC_FOLDERS.has(family)
    ? [family, ['database', ...inner].join('/')]
    : null;
}

/** The Azure address of a picture in the old bucket, or null when there is none. */
export function recoverLegacyImageUrl(value) {
  if (!isRetiredStorageUrl(value)) return null;
  const { hostname, pathname } = parse(value);
  const prefix = HOSTS[hostname];
  if (!pathname.startsWith(prefix)) return null;
  const parts = decode(pathname.slice(prefix.length)).split('/');
  const served = isPlainPath(parts) ? servedFrom(parts) : null;
  if (!served) return null;
  const path = servablePath(served[1]);
  return path.length <= MAX_PATH_LENGTH ? `/api/public/media/${served[0]}/${path}` : null;
}

/**
 * Whether a picture had already failed when the page's code took over a page that was sent ready
 * drawn: its error event came too early for `onError`. A lazy picture is left alone, because one
 * that has not been asked for yet looks the same, and so is an SVG, which may have no size.
 */
export function failedBeforePageStarted(img) {
  const cannotTell =
    img?.loading === 'lazy' || /\.svg(?:$|[?#])|^data:image\/svg/i.test(img?.currentSrc);
  return Boolean(img?.currentSrc) && !cannotTell && img.complete && img.naturalWidth === 0;
}
