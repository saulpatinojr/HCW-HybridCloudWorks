/**
 * Persisted Image Gallery folder list (admin_config/gallery_folders) and
 * server-side non-empty folder removal protection.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { GALLERY_COLLECTIONS, json } from './shared.js';

export const GALLERY_FOLDERS_CONFIG_ID = 'gallery_folders';
export const GALLERY_FOLDER_LIMIT = 100;

export const SEED_FOLDERS = Object.freeze([
  'default',
  'aws',
  'azure',
  'gcp',
  'finops',
  'architecture',
]);

const actor = (user) => user.email || user.preferred_username || user.oid || 'admin';
const readBody = async (request) => (await request.json().catch(() => null)) || {};

/** The folder list a PUT may store: lowercased, deduplicated, `default` first. */
export function cleanFolderList(value) {
  const folders = new Set(['default']);
  for (const folder of Array.isArray(value) ? value : []) {
    const name = String(folder || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._ -]+/g, '-')
      .slice(0, 40);
    if (name) folders.add(name);
  }
  return [...folders].slice(0, GALLERY_FOLDER_LIMIT);
}

const FOLDERS_UNREADABLE = 'The folder list could not be read, so nothing was changed. Try again.';

export async function readFolders(store) {
  const doc = await store
    .readDoc('admin_config', GALLERY_FOLDERS_CONFIG_ID, ADMIN_CONFIG_PARTITION)
    .catch(() => null);
  return cleanFolderList([...SEED_FOLDERS, ...(doc?.folders || [])]);
}

async function folderHasImages(store, folder) {
  if (typeof store.queryDocs !== 'function') return false;
  for (const collection of GALLERY_COLLECTIONS) {
    const rows = await store.queryDocs(
      collection,
      'SELECT TOP 1 c.id FROM c WHERE LOWER(c.folder) = @folder',
      [{ name: '@folder', value: folder }]
    );
    if (Array.isArray(rows) && rows.length > 0) return true;
  }
  return false;
}

/** GET /api/cms/images/folders — the persisted folder list plus the seeds. */
export async function getGalleryFoldersRoute(deps) {
  return json(200, { success: true, folders: await readFolders(deps.store) });
}

/** PUT /api/cms/images/folders — { folders: [] } replaces the list, refusing removal of non-empty folders. */
export async function putGalleryFoldersRoute(deps, { request, user }) {
  const { store, now } = deps;
  const body = await readBody(request);
  if (!Array.isArray(body.folders)) return json(400, { error: 'folders array required' });
  const folders = cleanFolderList(body.folders);
  const nextSet = new Set(cleanFolderList([...SEED_FOLDERS, ...folders]));
  // A save decides what may be removed from the stored list, so it must
  // have read that list. (A plain GET falls back to the built-in folders.)
  let existing;
  try {
    existing = await store.readDoc('admin_config', GALLERY_FOLDERS_CONFIG_ID, ADMIN_CONFIG_PARTITION);
  } catch {
    return json(503, { error: FOLDERS_UNREADABLE });
  }
  const previousFolders = cleanFolderList([...SEED_FOLDERS, ...(existing?.folders || [])]);
  for (const removed of previousFolders) {
    if (!nextSet.has(removed) && (await folderHasImages(store, removed))) {
      return json(409, {
        error: `Folder "${removed}" still contains images. Move or delete them first.`,
        folder: removed,
      });
    }
  }
  const nowIso = now().toISOString();
  if (existing) {
    await store.patchDoc(
      'admin_config',
      GALLERY_FOLDERS_CONFIG_ID,
      { folders, updatedAt: nowIso, updatedBy: actor(user) },
      { partitionKey: ADMIN_CONFIG_PARTITION }
    );
  } else {
    await store.upsertDoc('admin_config', {
      id: GALLERY_FOLDERS_CONFIG_ID,
      configScope: ADMIN_CONFIG_PARTITION,
      folders,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: actor(user),
    });
  }
  return json(200, {
    success: true,
    folders: cleanFolderList([...SEED_FOLDERS, ...folders]),
  });
}
