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
 * Only this site's own bucket, and only the folders Azure serves to the public. Whether the file
 * is there is not known here, so whatever draws one hides a picture that fails to load. The server
 * reads the same addresses in functions/src/lib/gallery/storage-ref.js, and
 * legacyImageUrl.test.js fails if the two differ.
 */
const OLD_BUCKET = 'hybridcloudworks-61e8d.appspot.com';
const PUBLIC_FOLDERS = new Set(['blogs', 'certifications', 'covers']);
/** The characters the media route accepts in a file's path (functions/src/lib/blob-paths.js). */
const FILE_PATH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,299}$/;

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

/** The Azure address of a picture in the old bucket, or null when there is none. */
export function recoverLegacyImageUrl(value) {
  if (!isRetiredStorageUrl(value)) return null;
  const { hostname, pathname } = parse(value);
  const prefix = HOSTS[hostname];
  if (!pathname.startsWith(prefix)) return null;
  const [folder, ...rest] = decode(pathname.slice(prefix.length)).split('/');
  const path = rest.join('/');
  const usable = FILE_PATH.test(path) && !path.includes('..') && !path.endsWith('/');
  return PUBLIC_FOLDERS.has(folder) && usable ? `/api/public/media/${folder}/${path}` : null;
}
